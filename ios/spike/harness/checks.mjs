// The checks on this Mac that need Xcode: M3 to M8 of SKELETON.md. None of them needs a phone or closes a P row.
//   node spike/harness/checks.mjs m3 m4 m5 m6
//   node spike/harness/checks.mjs m7 [--script smoke | rehearsal]
//   node spike/harness/checks.mjs m8
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { connect, createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { pinOf } from './cert.mjs';
import { readResults, validateLine } from './results.mjs';
import { APPLE_APPS, COMMANDS, FIELDS, SURFACES } from './rows.mjs';
import { GENERATED_FILE, prepare } from './run.mjs';
import { SCRIPTS as TYPED, markerText, textFits } from './typing.mjs';
import { startServer } from './wss.mjs';

const ios = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const scratch = resolve(ios, '..', '.context', 'tmp', 'ios');
const logs = join(scratch, 'spike-logs');
const PROJECT = 'spike/FSBSpike.xcodeproj';
const PROJECT_FILE = `${PROJECT}/project.pbxproj`;
const SCHEME = 'FSBSpikeRunner';
const TARGETS = ['FSBSpike', SCHEME];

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

/** The runner of M8 dials for this long before anybody listens, as it will behind the Local Network alert. */
const HARNESS_COMES_LATER_MS = 20_000;
/** Answers that are too much for a connection that nobody reads: each has some 600 bytes, and it holds about 800 KB. */
const WAITING_LINES = 4000;
/** What M8 asks a runner that was started without Xcode. The process is older than the harness, hence `allow_running`. */
const BARE_SCRIPT = [
  { wait: 'hello', launched_by: 'simctl-launch', install_method: 'simctl-install', cable: 'not_applicable', timeout_s: 300, allow_running: true },
  { cmd: 'evidence' },
  { cmd: 'start_report' },
  { cmd: 'wire_report' },
  { cmd: 'stop' },
];

/** What the simulator may answer to a command (D-43). Any other status is a fault of the spike. Where it can answer at all, a private call may be missing. */
const mayAnswer = ({ cmd, value }) => {
  const statuses = COMMANDS[cmd]?.sim ?? ['value'];
  // Our model of simulator has no camera button.
  const noButton = cmd === 'press_key' && value.key === 'camera' ? ['no_call_found'] : [];
  return statuses.includes('value') ? [...statuses, ...noButton, 'probe_missing', 'probe_raised'] : statuses;
};
/** The keys whose effect the simulator shows. It has no volume keys, lock key or camera button, and nothing happens at the action button. */
const SEEN_KEYS = ['home', 'app_switcher', 'return', 'delete', 'space', 'tab', 'text_a', 'text_1', 'back_edge_swipe', 'back_button'];
// 18 of 20, and so 1 of 1.
const hasLanded = ({ landed, times }) => Number.isInteger(landed) && landed * 10 >= times * 9;
/** What the runner pressed on its own notification came back, and the runner saw on which thread and when. */
const cameBack = (wanted) => ({ action, on_main_thread: isMain, arrived_during_xcuitest_call: isDuring }) => (
  action === wanted && typeof isMain === 'boolean' && typeof isDuring === 'boolean');
/**
 * Minimum counts: a line of `cmd` whose value holds what `match` says must pass `holds`. They look for faults in the
 * spike and are no evidence. A later plan enters its own together with its commands. With `isThere` our simulator has the
 * private calls of such a line, so an answer that one is missing is a fault too.
 */
const MINIMUMS = [
  { cmd: 'act_series', match: {}, holds: hasLanded, wants: '18 of 20 landed' },
  ...[['act_series', { route: 'private' }], ['multi_point_path', {}], ['type_cell', { method: 'private_text' }]].map(([cmd, match]) => (
    { cmd, match, isThere: true, holds: () => true, wants: 'been made by a call that is there' })),
  { cmd: 'multi_point_path', match: {}, holds: ({ zonesVisited }) => zonesVisited === 5, wants: 'a path through all five zones' },
  ...SEEN_KEYS.map((key) => ({ cmd: 'press_key', match: { key }, holds: ({ landed }) => landed === 1, wants: 'a key that landed' })),
  ...['fixture_webview', 'safari'].map((target) => ({ cmd: 'web_content', match: { target }, holds: ({ expected_link_found: isFound }) => isFound, wants: 'the link of the known page' })),
  { cmd: 'type_cell', match: {}, holds: textFits, wants: 'the checksum of typing.mjs and an exact that agrees with its own checksums' },
  ...[{ script: 'ascii' }, { method: 'paste' }].map((match) => ({ cmd: 'type_cell', match, holds: ({ exact }) => exact, wants: 'the exact text' })),
  { cmd: 'switch_series', match: { times: 50 }, holds: ({ right, left_clean: isClean }) => right >= 45 && isClean, wants: '45 of 50 right and a clean screen' },
  { cmd: 'notify_authorize', match: {}, isThere: true, holds: ({ authorization }) => authorization === 'authorized', wants: 'been authorized' },
  ...['notify_wait', 'notify_timed'].flatMap((cmd) => [['allow', 'ALLOW'], ['decline', 'DECLINE']].map(([press, action]) => (
    { cmd, match: { press }, isThere: cmd === 'notify_wait', holds: cameBack(action), wants: 'the action that was pressed' }))),
  ...['in_hand', 'other_app'].map((condition) => (
    { cmd: 'notify_timed', match: { condition }, isThere: true, holds: ({ action }) => ['ALLOW', 'DECLINE'].includes(action), wants: 'the action that was pressed' })),
  ...['locked', 'face_down'].map((condition) => ({ cmd: 'notify_timed', match: { condition }, holds: () => false, wants: 'said that it cannot be made here' })),
  { cmd: 'notify_own_tree', match: {}, isThere: true, holds: ({ node_count: nodes }) => nodes > 0, wants: 'the notification in the tree' },
  { cmd: 'notify_stale', match: {}, isThere: true, holds: cameBack('ALLOW'), wants: 'the answer from Notification Center' },
  // The banner of a message takes what is pressed in the top 100 points or so.
  { cmd: 'fixture_state', match: {}, holds: ({ button_top: top }) => top >= 140, wants: 'its button below the top 140 points' },
  ...['surface_read', 'surface_touch', 'interruption_auto_press'].map((cmd) => (
    { cmd, match: {}, isThere: true, holds: ({ closed: isClosed }) => isClosed === true, wants: 'closed behind it what it opened' })),
  { cmd: 'surface_read', match: {}, holds: ({ present, node_count: nodes }) => present && nodes > 0, wants: 'the surface in the tree' },
  // Its Control Center has no flashlight.
  ...SURFACES.filter((surface) => surface !== 'control_center').map((surface) => (
    { cmd: 'surface_touch', match: { surface }, holds: ({ changed: hasChanged }) => hasChanged === true, wants: 'been changed by the touch' })),
  // With "none" for both the handler was never on, and a phone would be said to press nothing by itself.
  {
    cmd: 'interruption_auto_press', match: {}, wants: 'met a handler that is on, which presses Continue and Don\'t Allow',
    holds: ({ signin_pressed: signin, calendar_pressed: calendar, alert_dismissed_unasked: isGone }) => signin === 'continue' && calendar === 'deny' && isGone === true,
  },
  {
    cmd: 'session_probe', match: {}, isThere: true, wants: 'found all five calls of the session',
    holds: (value) => ['shared_session', 'invalidation_handler', 'background_assertion', 'automation_mode', 'device_automation_mode'].every((name) => value[name] === 'returned'),
  },
  { cmd: 'session_cycle', match: {}, holds: ({ times, survived, reads_after: reads }) => survived === times && reads === times, wants: 'a read after every cycle' },
  { cmd: 'alive_sample', match: {}, holds: (value) => value.wall_ms > 0 && value.uptime_s > 0 && value.footprint_bytes > 0 && Boolean(value.thermal_state), wants: 'told its clocks, its memory and the heat' },
  {
    // Twice the five seconds, because other work loads this Mac.
    cmd: 'background_survival', match: {}, wants: 'a sample at least every ten seconds in the background and a read at the end',
    holds: ({ seconds, samples, max_gap_ms: gap, alive_at_end: isAlive, background_for_s: since }) => isAlive === true && samples >= seconds / 10 && gap <= 10_000 && since > 0,
  },
  {
    cmd: 'storage_sample', match: {}, wants: 'found the free space and its own files',
    holds: (value) => ['free_bytes', 'free_important_bytes', 'free_opportunistic_bytes', 'free_statfs_bytes', 'library_bytes', 'documents_bytes'].every((name) => value[name] > 0),
  },
  { cmd: 'call_closed_app', match: {}, holds: ({ snapshot_error: error, issues, runner_alive: isAlive }) => error !== 'none' && issues > 0 && isAlive === true, wants: 'outlived a call that failed' },
  { cmd: 'ping_hold', match: {}, holds: ({ sent, answered }) => sent > 0 && answered === sent, wants: 'an answer to every ping' },
  { cmd: 'long_run', match: {}, holds: ({ ended_by: by, sent, answered }) => by === 'schedule' && sent > 0 && answered >= sent * 0.9, wants: 'come to its end with its pings answered' },
  { cmd: 'loop_ten_minutes', match: {}, holds: ({ rounds, landed }) => rounds > 0 && landed >= rounds * 0.9, wants: 'landed nine taps of ten' },
  {
    cmd: 'loopback_test', match: {}, wants: 'been reached on 127.0.0.1 while it was in the background',
    holds: ({ reached, runner_in_background: isBehind, ms }) => reached === true && isBehind === true && ms > 0,
  },
  { cmd: 'pairing_route', match: { route: 'loopback' }, isThere: true, holds: ({ matched }) => matched === true, wants: 'the token that went over loopback' },
  { cmd: 'pairing_route', match: { route: 'shared' }, holds: () => false, wants: 'said that it cannot be made here' },
];

/** What a line lacks of its minimum, or null. */
export function shortfallOf(line) {
  // That no call was found is an answer only from a runner that says what became of the one that it tried.
  if (line.cmd === 'session_cycle' && line.status === 'no_call_found' && !line.detail) return 'has not tried a call that opens the session again';
  const missed = MINIMUMS.find(({ cmd, match, isThere = false, holds }) => (
    line.cmd === cmd && Object.entries(match).every(([key, value]) => line.value[key] === value) && (line.status === 'value' ? !holds(line.value) : isThere)));
  if (!missed) return null;
  const answer = [...(line.status === 'value' ? [] : [line.status, line.detail]), JSON.stringify(line.value)].join(' ');
  return `has not ${missed.wants}, which is a bug check and not evidence: ${answer}`;
}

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

/** A target names a file with an App Group and a Keychain group. Whether a team grants them, only a signed build can tell (D-47). */
function checkEntitlements(target) {
  const { output, log } = logged(`m5-settings-${target}`, 'xcodebuild', ['-showBuildSettings', '-json', '-project', PROJECT, '-target', target, '-sdk', 'iphoneos']);
  const named = JSON.parse(output.slice(output.indexOf('['))).find((one) => one.target === target)?.buildSettings.CODE_SIGN_ENTITLEMENTS;
  expect(named, `${target} names no entitlements file`, log);
  const file = join(ios, dirname(PROJECT), named);
  expect(existsSync(file), `${target} names ${named}, which is not there`, log);
  const { status, stdout } = spawnSync('plutil', ['-lint', file], { encoding: 'utf8' });
  expect(status === 0, `plutil -lint: ${stdout.trim()}`);
  const held = infoPlist(file);
  for (const group of ['com.apple.security.application-groups', 'keychain-access-groups']) {
    expect(held[group]?.length === 1, `${named} does not name one group under ${group}`);
  }
}

/** An Info.plist of a built product. */
function infoPlist(path) {
  expect(existsSync(path), `${path} is not there: run m4 and m5 first`);
  const { status, stdout, stderr } = spawnSync('plutil', ['-convert', 'json', '-o', '-', path], { encoding: 'utf8' });
  expect(status === 0, `plutil cannot read ${path}: ${stderr}`);
  return JSON.parse(stdout);
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Waits until `look` gives something, five minutes at most: other work loads this Mac. */
async function until(look, what, everyMs = 100) {
  const deadline = Date.now() + 300_000;
  for (;;) {
    const found = look();
    if (found) return found;
    expect(!isInterrupted, 'it was interrupted');
    expect(Date.now() < deadline, `waited in vain for ${what}`);
    await wait(everyMs);
  }
}

/** The processes that this check started and that still run. Nothing else is ever stopped. */
const started = new Set();
/** Set by Ctrl-C. The check in hand then starts nothing more, fails and cleans up behind itself. */
let isInterrupted = false;

/** Starts a command from ios/ with its output in a log file. `ended` gives its exit status. */
function start(name, command, args, env = {}) {
  expect(!isInterrupted, 'it was interrupted');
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

function xcrun(args, env = {}) {
  const { status, stdout, stderr } = spawnSync('xcrun', args, { encoding: 'utf8', env: { ...process.env, ...env } });
  expect(status === 0, `xcrun ${args.slice(0, 2).join(' ')}: ${stderr.trim()}`);
  return stdout.trim();
}

const simctl = (...args) => xcrun(['simctl', ...args]);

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
    // A simulator starts with the Mac's keyboard attached, and then keeps its own below the screen. A phone has none attached.
    simctl('spawn', id, 'defaults', 'write', 'com.apple.keyboard.preferences', 'AutomaticMinimizationEnabled', '-bool', 'false');
    return await body(id);
  } finally {
    for (const process_ of [...started]) await end(process_);
    for (const app of [RUNNER_ID, APP_ID]) spawnSync('xcrun', ['simctl', 'uninstall', id, app]);
    spawnSync('xcrun', ['simctl', 'shutdown', id]);
  }
}

function install(id) {
  for (const app of ['FSBSpike.app', `${SCHEME}-Runner.app`]) {
    simctl('install', id, join(SIMULATOR.derivedData, 'Build', 'Products', SIMULATOR.products, app));
  }
}

/** Starts the runner as its icon would: no Xcode, and nothing in its environment for the spike. */
function startBare(id) {
  // The host app carries no copy of XCTest. A phone finds it in the developer disk image, the simulator only by these.
  const developer = join(xcrun(['--sdk', 'iphonesimulator', '--show-sdk-platform-path']), 'Developer');
  xcrun(['simctl', 'launch', '--terminate-running-process', id, RUNNER_ID], {
    SIMCTL_CHILD_DYLD_FRAMEWORK_PATH: join(developer, 'Library', 'Frameworks'),
    SIMCTL_CHILD_DYLD_LIBRARY_PATH: join(developer, 'usr', 'lib'),
  });
}

/** A port that nobody listens on now. */
function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

/** The newest test run file of M4, or nothing. */
function testRunFile() {
  const products = join(SIMULATOR.derivedData, 'Build', 'Products');
  const files = existsSync(products) ? readdirSync(products).filter((name) => name.endsWith('.xctestrun')).map((name) => join(products, name)) : [];
  return files.sort((a, b) => statSync(a).mtimeMs - statSync(b).mtimeMs).at(-1);
}

/** Starts `serve` as a rehearsal, on a free port when none is named. The pages always stand on a free one. */
async function startHarness(name, { script, results, port: wanted = 0 }) {
  const harness = start(name, process.execPath, [join('spike', 'harness', 'run.mjs'), 'serve', '--sitting', 'rehearsal', '--script', script,
    '--results', results, '--state', IDENTITY.state, '--port', `${wanted}`, '--pages-port', '0']);
  const printed = (line) => line.exec(readFileSync(harness.log, 'utf8'))?.[1];
  const port = () => printed(/^listening on .*:(\d+)$/m);
  while (!port() && harness.status === undefined) await wait(100);
  expect(port(), 'the harness did not open its port', harness.log);
  return Object.assign(harness, { port: port(), pagesPort: printed(/^pages on .*:(\d+)\/a$/m) });
}

/** The lines of a script that came to its end. `runnerLog` tells more when the runner never said hello. */
function linesOf(harness, results, runnerLog = harness.log) {
  const lines = readResults(results);
  expect(lines.some(({ cmd, source }) => cmd === 'hello' && source === 'socket'), 'no hello arrived', runnerLog);
  expect(harness.status === 0, `the script did not come to its end: ${lastLine(harness.log)}`, harness.log);
  return lines;
}

/** The runner's own file, in its container. The path changes with every install. */
const journalFile = (id) => join(simctl('get_app_container', id, RUNNER_ID, 'data'), 'Documents', 'results.jsonl');
const journalOf = (id) => readResults(journalFile(id));

/** The way from the runner to a harness on `target`, which can fail as a radio does. */
async function openDoor(port, target) {
  const links = new Set();
  const server = createServer({ allowHalfOpen: true }, (runner) => {
    const link = { runner, harness: connect({ port: target, host: '127.0.0.1', allowHalfOpen: true }), isDead: false };
    links.add(link);
    const { harness } = link;
    runner.on('data', (bytes) => link.isDead || harness.write(bytes));
    harness.on('data', (bytes) => runner.write(bytes));
    for (const [one, other] of [[runner, harness], [harness, runner]]) {
      one.on('end', () => other.end());
      one.on('error', () => other.destroy());
    }
  });
  const open = () => new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(server.off('error', reject)));
  });
  await open();
  return {
    open,
    /** Nobody listens any more. The connection in hand lives on. */
    shut: () => server.close(),
    /** Nothing that the runner sends on its connection arrives any more, and nobody tells it. */
    kill: () => links.forEach((link) => Object.assign(link, { isDead: true })),
    /** Nobody takes what the runner sends on its connection any more, so that soon it can send nothing. What the harness sends still comes. */
    stall: () => links.forEach(({ runner }) => runner.pause()),
    close() {
      server.close();
      for (const { runner, harness } of links) [runner, harness].forEach((socket) => socket.destroy());
    },
  };
}

/** The answer to a series of presses whose fixture was ended meanwhile. One that was ended before its first press is asked again. */
async function endedSeries(id, send, heard) {
  for (let tries = 1; ; tries += 1) {
    const series = send('act_series', { gesture: 'tap_element', target: 'uikit_button', times: 30, route: 'public' });
    await wait(3000);
    const answer = await until(() => {
      const found = heard.find((message) => message.id === series.id);
      if (!found) spawnSync('xcrun', ['simctl', 'terminate', id, APP_ID]);
      return found;
    }, 'the answer to a series without its fixture', 5000);
    if (tries === 5 || !['not_in_front', 'no_counter'].includes(answer.detail)) return answer;
  }
}

/** The answer to a survival behind the fixture when this happens in the middle of it. */
async function survivalWith(happens, send, heard) {
  const survival = send('background_survival', { seconds: 30 });
  await until(() => heard.some((message) => message.id === survival.id), 'the first sample behind the fixture');
  happens();
  return until(() => heard.find((message) => message.id === survival.id && message.cmd === survival.cmd), 'the end of a survival behind the fixture');
}

/** Brings a message in, whose banner then hangs over the app in front for some seconds. */
function pushMessage(id) {
  const message = join(scratch, 'spike-message.json');
  writeFileSync(message, JSON.stringify({ aps: { alert: { title: 'Someone', body: 'A message that is too long for one line of a banner, so that iOS shows it on two' } } }));
  simctl('push', id, 'com.apple.MobileSMS', message);
}

/** The answer to a series of long presses while a message comes in every few seconds. Its banner takes what is pressed under it. */
async function seriesUnderBanners(id, send, heard) {
  const series = send('act_series', { gesture: 'long_press', target: 'long_press_target', times: 10, route: 'private' });
  return until(() => {
    const found = heard.find((answer) => answer.id === series.id);
    if (!found) pushMessage(id);
    return found;
  }, 'the answer to a series under banners', 2500);
}

/**
 * What no script can ask for: a connection that dies without a word, also under the answer to `stop`, a harness that
 * closes it, a port where nobody listens, a fixture that is ended in the middle of a series or of a survival behind it,
 * another app, the banner of a message and the prompt of another app over the fixture, and a line of the runner's own file
 * that was cut short.
 */
async function tryFaults(id, port) {
  const heard = [];
  const from = (cmd) => heard.filter((message) => message.cmd === cmd);
  const [key, cert, token] = ['key.pem', 'cert.pem', 'token'].map((name) => readFileSync(join(IDENTITY.state, name), 'utf8').trim());
  const hear = (message) => heard.push(message);
  let onHello = hear;
  const server = await startServer({ host: '127.0.0.1', port: 0, key, cert, token, onHello: (hello) => onHello(hello), onMessage: hear, onClose() {} });
  const door = await openDoor(port, server.port);
  try {
    mkdirSync(dirname(journalFile(id)), { recursive: true });
    appendFileSync(journalFile(id), '{"cmd":"read_tree","det');
    startBare(id);
    await until(() => from('hello').length === 1, 'the hello');
    let lastId = 0;
    const send = (cmd, args = {}) => {
      lastId += 1;
      const command = { id: lastId, cmd, args };
      server.send(command);
      return command;
    };
    const answerTo = (command) => until(() => heard.find((message) => message.id === command.id), `the answer to ${command.cmd}`);

    // The answer goes into the dead connection, and comes again on the next one.
    door.kill();
    const lost = send('evidence');
    await until(() => from('hello').length === 2, 'the hello after a dead connection');
    await answerTo(lost);
    // The harness cannot always know that a command arrived. One that comes twice is executed once.
    server.send(lost);
    await answerTo(send('evidence'));
    const answers = new Set(heard.filter((message) => message.id === lost.id).map(({ rseq }) => rseq));
    expect(answers.size === 1, `a command that was sent twice under one id was answered ${answers.size} times`);

    server.closeRunner(4001, 'replaced');
    await until(() => from('hello').length === 3, 'the hello after a close');
    const { value: report } = await answerTo(send('wire_report'));
    expect(report.last_close_code === 4001, `the harness closed with 4001, and the runner read ${report.last_close_code}`);

    door.shut();
    const pin = await answerTo(send('wrong_pin_check'));
    expect(pin.detail === 'no_state', `nobody was at the port, and wrong_pin_check says ${pin.status} ${JSON.stringify(pin.value)}`);
    await door.open();

    const { status, detail, value } = await endedSeries(id, send, heard);
    expect(detail === 'interrupted', `the fixture was ended in the middle of a series, which says ${status} ${detail ?? ''} ${JSON.stringify(value)}`);

    const disturbed = { 'the fixture was ended': () => simctl('terminate', id, APP_ID), 'Settings was opened over the fixture': () => simctl('launch', id, APPLE_APPS.settings) };
    for (const [what, happens] of Object.entries(disturbed)) {
      const end = await survivalWith(happens, send, heard);
      expect(end.detail === 'interrupted', `${what}, and background_survival says ${end.status} ${end.detail ?? ''} ${JSON.stringify(end.value)}`);
    }

    const held = await seriesUnderBanners(id, send, heard);
    expect(!shortfallOf(held), `messages came in during a series of long presses, which ${shortfallOf(held)}`);

    // iOS names SpringBoard beside the app while a banner is on the screen. The app is in front all the same.
    for (let times = 0; times < 3; times += 1) {
      pushMessage(id);
      await wait(1500);
      const { value: front } = await answerTo(send('front_app', { route: 'private', expect: 'fixture' }));
      expect(front?.matches && front.polls === 1, `a banner hung over the fixture, and front_app says ${JSON.stringify(front)}`);
    }

    // Nobody answers the location prompt of Maps, so it takes every press that is meant for the fixture.
    const { maps } = APPLE_APPS;
    simctl('privacy', id, 'reset', 'location', maps);
    await answerTo(send('set_apps', { apps: { maps } }));
    await answerTo(send('launch_app', { app: 'maps', route: 'public' }));
    for (let tries = 1; !(await answerTo(send('front_app', { route: 'private', expect: 'springboard' }))).value.matches; tries += 1) {
      expect(tries < 20, 'Maps did not ask for the location');
    }
    const covered = await answerTo(send('act_series', { gesture: 'tap_element', target: 'uikit_button', times: 3, route: 'public' }));
    expect(covered.detail === 'other_alert_open', `a prompt lay over the fixture, and the series says ${covered.status} ${covered.detail ?? ''} ${JSON.stringify(covered.value)}`);

    // A typing run waits a minute for somebody to answer it. It does not go through its cells under the prompt.
    const typing = send('type_run', { methods: ['xctest_text'], marker: '0a1b2c3d' });
    const closing = await until(() => heard.find((message) => message.id === typing.id && message.cmd === typing.cmd), 'the end of a typing run');
    const cells = heard.filter((message) => message.id === typing.id).length - 1;
    expect(closing.detail === 'other_alert_open' && cells === 0, `a prompt lay over the fixture, and the typing run says ${closing.status} ${closing.detail ?? ''} after ${cells} cells`);

    // A long run goes on beside the other commands, and through a connection that dies.
    const night = send('long_run', { hours: 1, ping_s: 5, sample_s: 5 });
    const ofNight = (cmd) => heard.filter((message) => message.id === night.id && message.cmd === cmd);
    await until(() => ofNight('alive_sample').length > 0, 'the first sample of a long run');
    await answerTo(send('evidence'));
    door.kill();
    const events = () => ofNight('wire_report').map((line) => line.detail);
    await until(() => events().includes('reconnected'), 'a long run that says that its connection is back');
    expect(events().includes('dropped:no_pong'), `the connection of a long run died without a word, and the runner says ${events().join(', ')}`);

    // More waits for the next connection than it can hold, and that one takes the hello and then nothing more. The pings end
    // it all the same, and the samples have gone on meanwhile.
    const hellos = from('hello').length;
    onHello = (hello) => {
      hear(hello);
      if (from('hello').length === hellos + 1) door.stall();
    };
    door.stall();
    const asked = Array.from({ length: WAITING_LINES }, () => send('evidence'));
    await until(() => from('hello').length === hellos + 2, 'the hello after a connection that took nothing');
    await answerTo(asked.at(-1));
    const ages = ofNight('alive_sample').map((line) => line.evidence.process_age_s).sort((a, b) => a - b);
    const longest = Math.max(...ages.slice(1).map((age, index) => age - ages[index]));
    expect(longest < 20, `a connection took nothing, and a long run with a sample every five seconds took none for ${longest} s`);

    // The last answer goes into a dead connection too. The runner ends only when it has arrived.
    door.kill();
    const stopped = await answerTo(send('stop'));
    const [end, ...more] = ofNight('long_run');
    expect(end?.value.ended_by === 'stop' && more.length === 0 && end.rseq < stopped.rseq, `stop came in a long run, which says ${JSON.stringify([end, ...more].map((line) => line?.value))}`);
    expect(end.value.reconnects >= 1 && end.value.sent > end.value.answered, `a long run lost its connection, and says ${JSON.stringify(end.value)}`);
  } finally {
    door.close();
    await server.stop();
  }
  const { run } = heard[0];
  const known = (list) => new Set(list.filter((line) => line.run === run).map(({ rseq }) => rseq));
  const kept = known(readResults(journalFile(id), { skipBroken: true }));
  const missing = [...known(heard)].filter((rseq) => !kept.has(rseq));
  expect(missing.length === 0, `the runner's own file lacks the lines ${missing.join(', ')}`);
}

/**
 * What must hold for the typing runs among the lines: each cell once, the slowest method last, and a time for each. No line
 * may hold what was typed, and the digits of a marker may stand under `marker` only.
 */
export function checkTyping(lines, log) {
  for (const { id, value } of lines.filter(({ cmd, status }) => cmd === 'type_run' && status === 'value')) {
    const cells = lines.filter((line) => line.cmd === 'type_cell' && line.id === id).map((line) => line.value);
    const wanted = value.methods.length * FIELDS.length * Object.keys(TYPED).length + 1;
    expect(cells.length === wanted && value.cells === wanted, `the typing run has ${cells.length} lines of ${wanted} cells, and says ${value.cells}`, log);
    const names = new Set(cells.map(({ field, script, method }) => `${field} ${script} ${method}`));
    expect(names.size === wanted, 'the typing run does not have each cell once', log);
    const slow = cells.findIndex(({ method }) => method === 'key_taps');
    expect(slow < 0 || cells.slice(slow, -1).every(({ method }) => method === 'key_taps'), 'the typing run goes on with another method after key_taps', log);
    expect(value.methods.every((method) => value.ms_per_method?.[method] > 0), 'the typing run does not tell the time of each method', log);
  }
  const markers = new Set(lines.map(({ value }) => value.marker).filter(Boolean));
  for (const line of lines) {
    const text = JSON.stringify({ ...line, value: { ...line.value, marker: undefined } });
    expect(![...Object.values(TYPED), markerText('')].some((typed) => text.includes(typed)), `the ${line.cmd} line ${line.seq} holds a typed text`, log);
    expect(![...markers].some((marker) => text.includes(marker)), `the ${line.cmd} line ${line.seq} holds the digits of the marker outside marker`, log);
  }
}

/** What the lines of the whole rehearsal must hold. A minimum looks at the lines that are there and misses none that is not. */
export function checkWhole(lines, log) {
  const missing = FIELDS.filter((field) => !lines.some(({ cmd, status, value }) => (
    cmd === 'type_cell' && status === 'value' && value.exact && value.field === field && value.script === 'ascii' && value.method === 'xctest_text')));
  expect(missing.length === 0, `no exact ascii by xctest_text in ${missing.join(', ')}`, log);
}

/** What must hold for the long run of the rehearsal: storage at both ends, and the phone and the pings so far at each interval. */
export function checkLongRun(lines, log) {
  const closing = lines.find(({ cmd, status }) => cmd === 'long_run' && status === 'value');
  expect(closing, 'no long_run came to its end', log);
  const samples = (cmd) => lines.filter((line) => line.cmd === cmd && line.id === closing.id);
  for (const [cmd, least] of [['storage_sample', 2], ['alive_sample', 3], ['battery_sample', 3]]) {
    expect(samples(cmd).length >= least, `the long run took ${samples(cmd).length} ${cmd}, and not ${least} or more`, log);
  }
  for (const { value } of [...samples('alive_sample'), closing]) {
    const missing = ['sent', 'answered', 'max_gap_ms', 'reconnects'].filter((name) => typeof value[name] !== 'number');
    expect(missing.length === 0, `a line of the long run does not tell ${missing.join(', ')}`, log);
  }
}

/** What must hold for the two other commands that send lines on their way: each line that the answer rests on is there, under the id of the command. */
export function checkSamples(lines, log) {
  const answerOf = (cmd) => lines.findLast((line) => line.cmd === cmd && line.status === 'value');
  const samples = (answer, cmd) => lines.filter((line) => line.cmd === cmd && line.id === answer.id).length;
  const [survival, loop] = ['background_survival', 'loop_ten_minutes'].map(answerOf);
  expect(survival && loop, 'no background_survival or no loop_ten_minutes came to its end', log);
  const alive = samples(survival, 'alive_sample');
  expect(alive === survival.value.samples, `background_survival says that it took ${survival.value.samples} samples, and sent ${alive}`, log);
  for (const cmd of ['battery_sample', 'storage_sample']) {
    expect(samples(loop, cmd) === 2, `loop_ten_minutes sent ${samples(loop, cmd)} ${cmd}, and not one before and one after`, log);
  }
}

/** What must hold for the lines of a rehearsal (M7 and M8). `start` is the evidence of how the runner was started. */
export function checkLines(lines, journal, start, log) {
  for (const line of lines) {
    const place = `line ${line.seq} (${line.cmd})`;
    const reasons = validateLine(line);
    expect(reasons.length === 0, `${place}: ${reasons.join('; ')}`, log);
    for (const [field, value] of Object.entries({ environment: 'simulator', ...start })) {
      expect(line.evidence[field] === value, `${place} has ${field} ${line.evidence[field]}, not ${value}`, log);
    }
    expect(line.evidence.screen_recording_active !== true, `${place} was sent while XCTest recorded the screen`, log);
    expect(mayAnswer(line).includes(line.status), `${place} is ${line.status} ${line.detail ?? ''}`, log);
    const shortfall = shortfallOf(line);
    expect(!shortfall, `${place} ${shortfall}`, log);
  }
  checkTyping(lines, log);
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
    expect(targets.length === TARGETS.length && TARGETS.every((target) => targets.includes(target)), 'the project does not have the two targets', log);
    expect(listed(output, 'Schemes').includes(SCHEME), `there is no shared scheme ${SCHEME}`, log);
    expect(!/DEVELOPMENT_TEAM|DevelopmentTeam/.test(readFileSync(join(ios, PROJECT_FILE), 'utf8')), 'the project file names a team');
  },

  /** It builds for the simulator. */
  m4: () => build('m4', SIMULATOR),

  /** It builds for a device with signing off (D-32). */
  m5() {
    build('m5', DEVICE, 'CODE_SIGNING_ALLOWED=NO');
    for (const target of TARGETS) checkEntitlements(target);
  },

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
      // iOS asks for the camera, the microphone and the calendar once. What an earlier rehearsal answered is forgotten here.
      simctl('privacy', id, 'reset', 'all', APP_ID);
      const harness = await startHarness(`m7-${script}-serve`, { script: join('spike', 'harness', 'scripts', `${script}.json`), results });
      const test = start(`m7-${script}-xcodebuild`, 'xcodebuild', ['test-without-building', '-xctestrun', testRunFile(),
        '-destination', `platform=iOS Simulator,id=${id}`, '-resultBundlePath', join(scratch, 'spike-xcresult', stamp), '-collect-test-diagnostics', 'never'], {
        TEST_RUNNER_SPIKE_HOST: '127.0.0.1',
        TEST_RUNNER_SPIKE_PORT: harness.port,
        TEST_RUNNER_SPIKE_PAGES_PORT: harness.pagesPort,
        TEST_RUNNER_SPIKE_PIN: pinOf(read('cert.pem')),
        TEST_RUNNER_SPIKE_TOKEN: read('token').trim(),
      });
      // The harness decides, not Xcode: a test that ended early leaves a script that cannot go on.
      await Promise.race([harness.ended, test.ended]);
      if (!await endsWithin(harness, 20)) await end(harness);
      const lines = linesOf(harness, results, test.log);
      expect(await endsWithin(test, 120), 'the test goes on after stop', test.log);
      checkLines(lines, journalOf(id), { start_method: 'xcodebuild', config_source: 'environment' }, harness.log);
      if (script === 'rehearsal') {
        checkWhole(lines, harness.log);
        checkLongRun(lines, harness.log);
        checkSamples(lines, harness.log);
      }
    });
    return results;
  },

  /** A runner that was started without Xcode, with the generated config, reaches a harness that comes later, and outlives `tryFaults`. */
  async m8() {
    const folder = dirname(GENERATED_FILE);
    expect(!existsSync(folder) || readdirSync(folder).length === 0,
      `${folder} holds a file. It may be the phone half's, so nothing was changed`);
    const stamp = stampNow();
    const results = join(scratch, 'spike-results', `bare-${stamp}.jsonl`);
    const script = join(logs, 'm8-script.json');
    mkdirSync(logs, { recursive: true });
    writeFileSync(script, JSON.stringify(BARE_SCRIPT, null, 2));
    const port = await freePort();
    try {
      prepare({ host: '127.0.0.1', port, state: IDENTITY.state });
      build('m8-build', SIMULATOR);
      await onSimulator(async (id) => {
        install(id);
        startBare(id);
        await wait(HARNESS_COMES_LATER_MS);
        const harness = await startHarness('m8-serve', { script, results, port });
        await harness.ended;
        const lines = linesOf(harness, results);
        checkLines(lines, journalOf(id), { start_method: 'bare', config_source: 'generated' }, harness.log);
        const { value } = lines.find((line) => line.cmd === 'wire_report');
        expect(value.dials >= 2, `the runner dialled ${value.dials} times, so it never met a closed port`, harness.log);
        await tryFaults(id, port);
      });
    } finally {
      rmSync(GENERATED_FILE, { force: true });
    }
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
  const interrupt = () => {
    isInterrupted = true;
    started.forEach(({ child }) => child.kill('SIGTERM'));
  };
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
