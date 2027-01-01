// One result line: how it is made, what it may hold, when it counts, and where it is written.
// The contract is SKELETON.md, "The wire contract".
import { appendFileSync, closeSync, constants, existsSync, mkdirSync, openSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contentKey } from './key.mjs';
import { APP_KEYS, COMMANDS, CONDITIONS, DIRECTIONS, FIELDS, GESTURES, KEYS, LOCK_SIGNALS, METHODS, PRESSES, ROWS, SURFACES, THERMAL_STATES } from './rows.mjs';
import { SCRIPTS, textFits } from './typing.mjs';

const TRACKED_RESULTS = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'results');

export const STATUSES = ['value', 'not_possible_on_simulator', 'probe_missing', 'probe_raised', 'no_call_found', 'refused', 'error'];
const SOURCES = ['socket', 'journal', 'owner', 'mac'];
export const ROW_IDS = ['meta', ...ROWS.map((row) => row.id)];

/** A word of the runner about itself: a model, a build, a version. No spaces, so no sentence. */
const isWord = (value) => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9,._-]{0,39}$/.test(value);
const isFlag = (value) => typeof value === 'boolean';
const isAmount = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const oneOf = (...list) => (value) => list.includes(value);

/** What only the runner knows, and what each field may hold. */
const RUNNER_FIELDS = {
  environment: oneOf('simulator', 'device'),
  model: isWord,
  os_build: isWord,
  runner_build: isWord,
  configuration: isWord,
  start_method: oneOf('xcodebuild', 'bare'),
  debugger: isFlag,
  process_age_s: isAmount,
  minutes_since_restart: isAmount,
  screen_recording_active: isFlag,
  frameworks_embedded: isFlag,
  config_source: isWord,
  low_power: isFlag,
};

/** What only the Mac knows: the words that each label may be. */
export const LABELS = {
  launched_by: ['xcodebuild-test', 'simctl-launch', 'devicectl-launch', 'icon', 'icon-xcode-installed', 'link'],
  install_method: ['simctl-install', 'xcodebuild', 'devicectl-install'],
  cable: ['attached', 'detached', 'not_applicable'],
  build_variant: ['default', 'embedded', 'resigned', 'resigned_free', 'link'],
  sitting: ['rehearsal', 'first', 'unattended', 'second'],
};
const HARNESS_FIELDS = Object.fromEntries(Object.entries(LABELS).map(([field, words]) => [field, oneOf(...words)]));

const EVIDENCE_RULES = { ...RUNNER_FIELDS, ...HARNESS_FIELDS };
export const EVIDENCE_FIELDS = Object.keys(EVIDENCE_RULES);
/** iOS may refuse to tell these, so they may be null in any line. A null never counts. */
const MAY_BE_NULL = ['model', 'debugger', 'minutes_since_restart', 'screen_recording_active'];

/** A name from a closed list, such as `tap_element` or `fixture:tap`. Never what a screen says. */
const NAME = /^[a-z][a-z0-9_:]*$/;
/** The four inputs of a content key, joined by a bar. They are text of the fixture, the only text that may hold a space. */
const KEY_INPUTS = /^[\w .,:-]*(?:\|[\w .,:-]*){3}$/;
/** What `contentKey` gives, and `checksum` of typing.mjs. */
const KEY = /^[0-9a-f]{16}$/;
/** Such as `17.0`. */
const VERSION = /^\d{1,3}(?:\.\d{1,3}){1,2}$/;
/** The digits that make the marker of a typing run one of a kind. */
const MARKER = /^[0-9a-f]{8}$/;
const wordOf = (...words) => new RegExp(`^(?:${words.join('|')})$`);
/** What became of a private call. */
const OUTCOME = wordOf('missing', 'raised', 'nothing', 'returned');
/** The same for a call of the session, which can also say no, or say nothing for a while. */
const SESSION_CALL = wordOf('missing', 'raised', 'nothing', 'returned', 'denied', 'no_reply');
const LOCK_STATE = wordOf('locked', 'unlocked', 'unknown');
/** What text may stand under a key of `value`. A plan that adds such a key gives it the narrowest rule that fits. */
const TEXT_RULES = {
  action: wordOf('ALLOW', 'DECLINE', 'opened', 'dismissed', 'none'),
  app: wordOf(...APP_KEYS),
  authorization: wordOf('authorized', 'denied', 'not_determined', 'provisional', 'ephemeral', 'unknown'),
  automation_mode: SESSION_CALL,
  background_assertion: SESSION_CALL,
  battery_state: wordOf('unplugged', 'charging', 'full', 'unknown'),
  calendar_pressed: wordOf('allow', 'deny', 'none'),
  condition: wordOf(...CONDITIONS),
  default_handler: OUTCOME,
  device_automation_mode: SESSION_CALL,
  direction: wordOf(...DIRECTIONS),
  encoded_call: OUTCOME,
  ended_by: wordOf('schedule', 'stop'),
  encoding: wordOf('png', 'jpeg'),
  expect: wordOf(...APP_KEYS, 'fixture', 'springboard'),
  expected_checksum: KEY,
  field: wordOf(...FIELDS),
  first_signal: wordOf(...LOCK_SIGNALS),
  gesture: wordOf(...Object.keys(GESTURES)),
  got_checksum: KEY,
  handler_switch: OUTCOME,
  /** The name that iOS gives its own view of a notification. Any other is `other`. */
  identifier: /^(?:Notification[A-Za-z]{1,40}|other|none)$/,
  invalidation_handler: SESSION_CALL,
  key: wordOf(...KEYS),
  lock_signal: LOCK_STATE,
  marker: MARKER,
  max_thermal_state: wordOf(...THERMAL_STATES),
  method: wordOf(...METHODS),
  methods: wordOf(...METHODS),
  mode: NAME,
  owned_by: wordOf('springboard', 'fixture', 'other'),
  press: wordOf(...PRESSES),
  /** The step that a command begins which may end the runner. */
  progress: /^(?:cycle_\d{1,3}|armed|fired|read_after)$/,
  proof: wordOf('field_length', 'previous_screen', 'springboard_front', 'front_app_changed', 'none'),
  reported_key: wordOf(...APP_KEYS, 'fixture', 'springboard', 'other', 'several', 'none'),
  /** The call that was made, or for `pairing_route` the way that the token took. */
  route: wordOf('public', 'private', 'public_scan', 'shared', 'loopback'),
  screen: NAME,
  script: wordOf(...Object.keys(SCRIPTS), 'marker'),
  shared_session: SESSION_CALL,
  signin_pressed: wordOf('continue', 'cancel', 'none'),
  /** The domain and the code of an error, the name of an exception, or that there was neither. */
  snapshot_error: /^(?:none|unnamed_error|raised:[A-Za-z]{1,80}|(?:com\.apple\.[A-Za-z0-9._-]{1,80}|[A-Za-z0-9_-]{1,80}):-?\d{1,10})$/,
  surface: wordOf(...SURFACES),
  target: NAME,
  thermal_state: wordOf(...THERMAL_STATES),
  until: wordOf('locked', 'unlocked'),
  user_presence: wordOf('missing', 'raised', 'nothing', 'supported', 'not_supported'),
  user_present: OUTCOME,
  /** What the socket was doing while an alert lay over the screen. */
  wire_state: wordOf('setup', 'waiting', 'preparing', 'ready', 'failed', 'cancelled'),
  woke_by: wordOf('user_present', 'home', 'none', 'unknown'),
  host_min_os: VERSION,
  inputs_before: KEY_INPUTS,
  inputs_after: KEY_INPUTS,
  key_before: KEY,
  key_after: KEY,
  // What each signal says, which stands under `signals`.
  ...Object.fromEntries(LOCK_SIGNALS.map((signal) => [signal, LOCK_STATE])),
};
const MAX_STRING = 120;
/** A time in seconds or milliseconds, such as `seconds_to_fire`, `delay_s` or `max_ms`. */
const TIME_KEY = /(?:^|_)(?:s|ms|seconds)(?:_|$)/;

/** The keys of `value` that may hold text. */
export const VALUE_STRING_KEYS = Object.keys(TEXT_RULES);
/** The keys `value` may hold, at any depth. A plan that adds a key adds it here in the same change. */
export const ALLOWED_FIELDS = [
  ...VALUE_STRING_KEYS,
  'alert_dismissed_unasked', 'alerts', 'alive_at_end', 'answered', 'app_nodes', 'arrived_during_xcuitest_call', 'autocorrect_changed', 'background_for_s',
  'banners', 'battery_level', 'button_count', 'button_top', 'by_public_scan', 'bytes', 'caches_bytes', 'can_read_after', 'cases', 'cells', 'changed',
  'charging', 'child_count', 'closed', 'connect_ms', 'connected', 'container_there', 'count', 'default_add_status', 'delay_s', 'dials', 'documents_bytes',
  'duration_s', 'durations_ms', 'element_type', 'encoded_ms', 'exact', 'expected_link_found', 'fired', 'footprint_bytes', 'free_bytes', 'free_important_bytes',
  'free_opportunistic_bytes', 'free_statfs_bytes', 'got_length', 'got_scalars', 'hours', 'id', 'ids', 'in_list', 'interruption_handler_off', 'interval_s',
  'issues', 'known_listed', 'landed', 'last_close_code', 'left_clean', 'library_bytes', 'links', 'listed', 'lock_screen', 'looks', 'made_before', 'make_ms',
  'matched', 'matches', 'max_depth', 'max_depth_seen', 'max_gap_ms', 'max_late_ms', 'max_ms', 'max_proof_ms', 'mean_ms', 'ms', 'ms_per_method',
  'ms_to_first_correct', 'names_local_network', 'node_count', 'nodes_after', 'nodes_before', 'on_main_thread', 'open_ms', 'opened', 'paste_prompt', 'ping_s',
  'points', 'polls', 'present', 'projected_tokens_estimate', 'protected_data_notified', 'reached', 'reads_after', 'reconnects', 'refused',
  'report_results_to_ide', 'right', 'rounds', 'row', 'runner_alive', 'runner_in_background', 'same_key', 'sample_s', 'samples', 'scan_ms', 'seconds',
  'seconds_post_to_answer', 'seconds_to_fire', 'seconds_visible', 'seen', 'sent', 'session_identifier_present', 'session_open', 'shared_add_status', 'signals',
  'springboard_nodes', 'static_texts', 'survived', 'system_data_gb', 'tap_count', 'text_fields', 'timeout_s', 'times', 'tmp_bytes', 'uptime_s', 'wall_ms',
  'web_content_present', 'web_views', 'zonesVisited',
  // The times of a typing run, which stand under `ms_per_method`.
  ...METHODS,
  // The eight cases of `switch_series`, which stand under `cases`.
  'fixture', 'safari', 'settings', 'home', 'app_switcher', 'system_alert', 'share_sheet', 'unknown_app',
];

// These look inside longer words too: "id" and "device" end in hex digits, so a boundary would hide what follows them.
/** A device identifier, or 32 hex digits in a row: an older identifier, a UUID without dashes or the token. */
const DEVICE_ID = /[0-9a-f]{8}-[0-9a-f]{16}|[0-9a-f]{32}/i;
const UUID = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/i;
/** With dashes it is an address in a host name. */
const IPV4 = /\d{1,3}(?:[.-]\d{1,3}){3}/;
/** An IPv6 or a hardware address. A time has two colons only. */
const COLON_ADDRESS = /(?:[0-9a-f]{1,4}:){3,}[0-9a-f]{1,4}|::[0-9a-f]|[0-9a-f]::/i;

/** True for text that holds a device identifier or a UUID. `check.mjs` asks the same of the results files. */
export const holdsIdentifier = (text) => DEVICE_ID.test(text) || UUID.test(text);
const holdsAddress = (text) => IPV4.test(text) || COLON_ADDRESS.test(text);

/** One word, or an Apple or XCTest error domain, a colon and a number. */
const isDetail = (value) => typeof value === 'string' && value.length <= 80
  && (/^[A-Za-z0-9_:+-]+$/.test(value) || /^com\.apple\.[A-Za-z0-9._-]+:-?\d+$/.test(value));
const isPart = (value) => typeof value === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(value);
const isCommand = (value) => typeof value === 'string' && /^(?:[a-z][a-z0-9_]{0,39}|mac:[a-z-]{1,40})$/.test(value);
const isRun = (value) => typeof value === 'string' && /^[0-9a-f]{8}$/.test(value);
const isTime = (value) => typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value);
const isCount = (value) => Number.isInteger(value) && value >= 0;
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** What each field of a line may hold. */
const LINE_RULES = {
  seq: isCount,
  at: isTime,
  id: isCount,
  run: isRun,
  rseq: isCount,
  cmd: isCommand,
  row: oneOf(...ROW_IDS),
  part: isPart,
  source: oneOf(...SOURCES),
  status: oneOf(...STATUSES),
  value: isObject,
  detail: isDetail,
  duration_ms: isAmount,
  evidence: isObject,
};
/** `appendResult` gives these two, so a line that was just built has none. */
const GIVEN_ON_WRITE = ['seq', 'at'];

/** Whether the keys that a runner gives come from the inputs it gives with them, by our own count. */
function keysFit({ same_key: isSame, key_before: before, key_after: after, inputs_before: first, inputs_after: last }) {
  const fits = (key, inputs) => typeof inputs === 'string' && inputs.split('|').length === 4 && contentKey(inputs.split('|')) === key;
  return fits(before, first) && fits(after, last) && isSame === (before === after);
}

/** The answers that we count again ourselves, and the detail of the error that takes the place of one that does not hold. */
const COUNTED_AGAIN = {
  stable_key: { holds: keysFit, detail: 'key_mismatch' },
  type_cell: { holds: textFits, detail: 'checksum_mismatch' },
};

/**
 * The command that a line came from. A longer command sends lines of its own kind and of others: the steps of the two that
 * may end the runner have `progress`, and a sample repeats the arguments of the command that took it.
 */
export function commandOf({ cmd, value }) {
  if (cmd === 'evidence' && typeof value?.progress === 'string') return value.progress.startsWith('cycle_') ? 'session_cycle' : 'invalidation_watch';
  if (!['alive_sample', 'battery_sample', 'storage_sample', 'wire_report'].includes(cmd)) return cmd;
  if (value?.sample_s !== undefined) return 'long_run';
  if (value?.seconds !== undefined) return cmd === 'alive_sample' ? 'background_survival' : 'loop_ten_minutes';
  return cmd;
}

/**
 * Line for a runner's hello or answer. `row` and `part` come from the command when the script names none.
 * `labels` holds the five fields of the harness. What the runner says about them is dropped.
 */
export function buildLine(message, { labels, row, part, source = 'socket' }) {
  const isHello = message.cmd === 'hello';
  const command = commandOf(message);
  const home = isHello ? { row: 'S1', part: 'start' } : Object.hasOwn(COMMANDS, command) ? COMMANDS[command] : null;
  const again = message.status === 'value' && Object.hasOwn(COUNTED_AGAIN, message.cmd) ? COUNTED_AGAIN[message.cmd] : null;
  const { status, detail } = again && !again.holds(message.value ?? {}) ? { status: 'error', detail: again.detail } : message;
  return {
    id: message.id ?? null,
    run: message.run,
    rseq: message.rseq,
    cmd: message.cmd,
    row: row ?? home?.row ?? 'meta',
    part: part ?? home?.part ?? null,
    source,
    status: isHello ? 'value' : status,
    value: message.value ?? {},
    detail: detail || null,
    duration_ms: message.duration_ms ?? null,
    evidence: { ...message.evidence, ...Object.fromEntries(Object.keys(HARNESS_FIELDS).map((field) => [field, labels?.[field]])) },
  };
}

/**
 * Line with no runner behind it: a `mac` verb, a `no_hello`, `no_answer` or `not_sent`, or what the owner saw.
 * `lines` are those of the file it goes to, `labels` those of the last `wait`, `flags` those of the harness.
 */
export function buildMacLine(entry, { lines, labels, flags }) {
  const lastHello = lines.findLast((line) => line.cmd === 'hello')?.evidence;
  const evidence = {};
  for (const field of Object.keys(RUNNER_FIELDS)) evidence[field] = lastHello?.[field] ?? null;
  evidence.environment ??= 'device';
  for (const field of Object.keys(HARNESS_FIELDS)) {
    evidence[field] = labels?.[field] ?? lastHello?.[field] ?? flags?.[field] ?? null;
  }
  return {
    id: entry.id ?? null,
    run: entry.run ?? null,
    rseq: null,
    cmd: entry.cmd,
    row: entry.row ?? 'meta',
    part: entry.part ?? null,
    source: entry.source,
    status: entry.status,
    value: entry.value ?? {},
    detail: entry.detail ?? null,
    duration_ms: entry.duration_ms ?? null,
    evidence,
  };
}

/** The reasons why a line may not be written or shown. An empty list means it is sound. No reason repeats a value. */
export function validateLine(line) {
  if (!isObject(line)) return ['the line is no object'];
  const reasons = [];
  const withoutRunner = line.source === 'mac' || line.source === 'owner';
  const mayBeNull = (field) => {
    if (field === 'part' || field === 'detail') return true;
    if (field === 'id' || field === 'duration_ms') return withoutRunner || line.cmd === 'hello';
    return withoutRunner && (field === 'run' || field === 'rseq');
  };

  for (const field of Object.keys(line)) if (!Object.hasOwn(LINE_RULES, field)) reasons.push('the line holds an unknown field');
  for (const [field, holds] of Object.entries(LINE_RULES)) {
    const value = line[field];
    if (value === undefined && GIVEN_ON_WRITE.includes(field)) continue;
    if (value === undefined) reasons.push(`${field} is missing`);
    else if (value === null ? !mayBeNull(field) : !holds(value)) reasons.push(`${field} holds what it may not`);
  }

  if (isObject(line.evidence)) {
    for (const field of Object.keys(line.evidence)) if (!Object.hasOwn(EVIDENCE_RULES, field)) reasons.push('evidence holds an unknown field');
    for (const [field, holds] of Object.entries(EVIDENCE_RULES)) {
      const value = line.evidence[field];
      if (value === undefined) reasons.push(`evidence.${field} is missing`);
      else if (value === null ? !withoutRunner && !MAY_BE_NULL.includes(field) : !holds(value)) {
        reasons.push(`evidence.${field} holds what it may not`);
      }
    }
  }

  if (isObject(line.value)) checkValue(line.value, null, reasons);
  forEachText(line, (text) => {
    if (holdsIdentifier(text)) reasons.push('the line holds a device identifier or a UUID');
    if (holdsAddress(text)) reasons.push('the line holds an address');
  });
  return [...new Set(reasons)];
}

/** `key` is the key that `value` stands under. A list passes its own key on. */
function checkValue(value, key, reasons) {
  if (Array.isArray(value)) {
    if (value.includes(null)) reasons.push(`value.${key} holds a list with a gap`);
    for (const item of value) checkValue(item, key, reasons);
  } else if (isObject(value)) {
    for (const [name, item] of Object.entries(value)) {
      if (ALLOWED_FIELDS.includes(name)) checkValue(item, name, reasons);
      else reasons.push('value holds a field outside ALLOWED_FIELDS');
    }
  } else if (typeof value === 'string') {
    if (!VALUE_STRING_KEYS.includes(key)) reasons.push(`value.${key} may not hold text`);
    else if (value.length > MAX_STRING || !TEXT_RULES[key].test(value)) reasons.push(`value.${key} holds text it may not`);
  } else if (typeof value === 'number' && !Number.isFinite(value)) {
    // JSON has no such number and would write null.
    reasons.push(`value.${key} holds a number that is not finite`);
  } else if (typeof value === 'number' && value < 0 && TIME_KEY.test(key)) {
    // It was measured from something else than it says.
    reasons.push(`value.${key} holds a time below zero`);
  }
}

function forEachText(value, visit) {
  if (typeof value === 'string') visit(value);
  else if (value !== null && typeof value === 'object') for (const item of Object.values(value)) forEachText(item, visit);
}

/** The counting rule of SKELETON.md (D-13, D-14). `countedVariant` is `default`, or `embedded` once plan 08 says so. */
export function counts(line, { countedVariant = 'default' } = {}) {
  if (validateLine(line).length > 0) return false;
  const { evidence } = line;
  return (line.source === 'socket' || line.source === 'journal')
    && evidence.environment === 'device'
    && evidence.launched_by === 'icon'
    && evidence.install_method === 'devicectl-install'
    && evidence.cable === 'detached'
    && evidence.debugger === false
    && evidence.start_method === 'bare'
    && evidence.build_variant === countedVariant;
}

/** The real path of a file that may not exist yet, so that a link or another spelling is no way around the folder rule. */
function realFile(path) {
  const full = resolve(path);
  return existsSync(full) ? realpathSync.native(full) : join(realFile(dirname(full)), basename(full));
}

function isInside(folder, file) {
  const way = relative(realFile(folder), realFile(file));
  return way !== '' && way !== '..' && !way.startsWith('../');
}

/**
 * O_EXLOCK of macOS, which Node has no name for. The file is locked while it is open, so `observe` can write beside
 * `serve`. The system takes the lock back from a process that ends.
 */
const LOCKED = process.platform === 'darwin' ? 0x20 : 0;

/** The `seq` in the text of one line, or 0 when that line was cut short. */
function seqOf(text) {
  try {
    const { seq } = JSON.parse(text);
    return isCount(seq) ? seq : 0;
  } catch {
    return 0;
  }
}

/** Whether a file lies where device lines go, under `spike/results/` (D-49). `deviceRoot` stands in for that folder in tests. */
export const isDeviceFile = (file, { deviceRoot = TRACKED_RESULTS } = {}) => isInside(deviceRoot, file);

/**
 * Appends one line with the next `seq` and the time, and gives it back. A line before it that was cut short stays as it is.
 * Device lines go into a device file, simulator lines anywhere else.
 */
export function appendResult(file, line, { deviceRoot } = {}) {
  const inDeviceRoot = isDeviceFile(file, { deviceRoot });
  const isDevice = line.evidence?.environment === 'device';
  if (inDeviceRoot && !isDevice) throw new Error('a simulator line may not be written among the device results');
  if (!inDeviceRoot && isDevice) throw new Error('a device line may only be written among the device results');
  const { seq: _seq, at: _at, ...built } = line;
  const reasons = validateLine(built);
  if (reasons.length > 0) throw new Error(`the line was not written: ${reasons.join('; ')}`);
  mkdirSync(dirname(file), { recursive: true });
  const opened = openSync(file, constants.O_RDWR | constants.O_CREAT | constants.O_APPEND | LOCKED);
  try {
    const before = readFileSync(opened, 'utf8');
    const last = before.split('\n').reduce((highest, text) => Math.max(highest, seqOf(text)), 0);
    const whole = { seq: last + 1, at: new Date().toISOString(), ...built };
    const ending = before === '' || before.endsWith('\n') ? '' : '\n';
    appendFileSync(opened, `${ending}${JSON.stringify(whole)}\n`);
    return whole;
  } finally {
    closeSync(opened);
  }
}

/**
 * The lines of one file, or of every `.jsonl` file in a folder, the file that was begun first at the head.
 * It throws at a line that was cut short. With `skipBroken` such a line is left out: a sitting must go on, the table says
 * how many it left out (`brokenIn`), and nobody edits a results file by hand.
 */
export function readResults(path, { skipBroken = false } = {}) {
  return placedLines(path, skipBroken).map(({ line }) => line);
}

/** The whole lines under `path` that `validateLine` rejects, as `<file>:<line>: <reasons>`. */
export function faultsIn(path) {
  return placedLines(path, true).flatMap(({ place, line }) => {
    const reasons = validateLine(line);
    return reasons.length === 0 ? [] : [`${place}: ${reasons.join('; ')}`];
  });
}

/** How many lines of each file in a folder were cut short, by file name. Files without such a line are not named. */
export function brokenIn(folder) {
  const broken = {};
  for (const name of resultFiles(folder)) {
    const count = readFileSync(join(folder, name), 'utf8').split('\n').filter((text) => text !== '' && !isJson(text)).length;
    if (count > 0) broken[name] = count;
  }
  return broken;
}

function isJson(text) {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

const resultFiles = (folder) => (existsSync(folder) ? readdirSync(folder).filter((name) => name.endsWith('.jsonl')).sort() : []);

function placedLines(path, skipBroken = false) {
  if (!existsSync(path)) return [];
  if (statSync(path).isDirectory()) {
    const files = resultFiles(path).map((name) => placedLines(join(path, name), skipBroken));
    const begun = (lines) => Date.parse(lines[0]?.line?.at ?? 0);
    return files.sort((a, b) => begun(a) - begun(b)).flat();
  }
  return readFileSync(path, 'utf8').split('\n').flatMap((text, index) => {
    if (text === '') return [];
    const place = `${basename(path)}:${index + 1}`;
    if (isJson(text)) return [{ place, line: JSON.parse(text) }];
    if (skipBroken) return [];
    throw new Error(`${place} is no JSON line`);
  });
}

/**
 * Drops a line that is there twice, and puts the lines of each run in the order of their `rseq`.
 * A line is known by `run` and `rseq` together. One that `collect` brought in later stands at the end of its file.
 */
export function inOrder(lines) {
  const seen = new Set();
  const kept = lines.filter((line) => {
    if (line.run === null || line.rseq === null) return true;
    const key = `${line.run} ${line.rseq}`;
    return !seen.has(key) && seen.add(key);
  });
  const places = new Map();
  kept.forEach((line, place) => {
    if (line.run === null || line.rseq === null) return;
    places.set(line.run, [...(places.get(line.run) ?? []), place]);
  });
  const ordered = [...kept];
  for (const own of places.values()) {
    const sorted = own.map((place) => kept[place]).sort((a, b) => a.rseq - b.rseq);
    own.forEach((place, index) => {
      ordered[place] = sorted[index];
    });
  }
  return ordered;
}

const ascending = (numbers) => [...numbers].sort((a, b) => a - b);

export function median(numbers) {
  if (numbers.length === 0) return null;
  const sorted = ascending(numbers);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** By nearest rank: the smallest number that at least 90 of 100 do not exceed. */
export function percentile90(numbers) {
  if (numbers.length === 0) return null;
  return ascending(numbers)[Math.ceil((numbers.length * 9) / 10) - 1];
}
