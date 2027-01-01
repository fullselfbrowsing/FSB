// Writes spike/MEASUREMENTS.md from the result lines (D-11). Nothing else writes that file.
//   node spike/harness/render.mjs            writes the table
//   node spike/harness/render.mjs --check    exits 1 when the file is not what this script gives
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { brokenIn, commandOf, counts, faultsIn, inOrder, median, percentile90, readResults } from './results.mjs';
import { COMMANDS, DIRECTIONS, FIELDS, GESTURES, LOCK_SIGNALS, METHODS, ROWS, S7_BAR, THERMAL_STATES } from './rows.mjs';
import { SCRIPTS, windowOf } from './typing.mjs';

const spike = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const NOT_CHECKED = 'Not checked';

/** Text that stays inside one cell. */
const cell = (text) => String(text).replace(/\s+/g, ' ').replace(/\|/g, '\\|').trim();
const round = (number) => String(Math.round(number * 100) / 100);

/** One value of an answer in words. A list of numbers becomes its median and 90th percentile. */
function shown(value) {
  if (Array.isArray(value)) {
    if (value.length === 0 || !value.every((item) => typeof item === 'number')) return value.map(shown).join(' and ') || 'none';
    return `median ${round(median(value))}, 90th percentile ${round(percentile90(value))}, of ${value.length}`;
  }
  if (value !== null && typeof value === 'object') return Object.entries(value).map(([key, item]) => `${key} ${shown(item)}`).join(' ');
  return typeof value === 'number' ? round(value) : String(value);
}

const ms = (number) => `${number < 10 ? round(number) : Math.round(number)} ms`;

const isOfRunner = ({ source }) => source === 'socket' || source === 'journal';
/** A line that a command sends on its way. It tells how far the command came, and nothing more once its answer is there. */
const isStep = (line) => isOfRunner(line) && (line.cmd === 'evidence' ? line.value.progress !== undefined : line.cmd === 'alive_sample' && commandOf(line) === 'background_survival');
/** Whether a runner answered a command of the row. What the owner saw, what the Mac read and any other command hold other values. */
const isOfItsRow = (line) => isOfRunner(line) && COMMANDS[commandOf(line)]?.row === line.row;

/** What a line says, without how it was taken. `words` puts the value of an answer into the words of its row, if it has some. */
function said(line, words) {
  // The digits of the marker are for the search in the phone's log only.
  const values = Object.entries(line.value).filter(([key]) => key !== 'marker').map(([key, value]) => `${key} ${shown(value)}`);
  if (line.status !== 'value') return [line.status.replace(/_/g, ' '), line.detail, ...values].filter(Boolean).join(', ');
  if (line.cmd === 'hello') return 'said hello';
  if (line.source === 'owner' && typeof line.value.seen === 'boolean') return line.value.seen ? 'yes' : 'no';
  const inWords = words && isOfItsRow(line) ? words(line.value, line) : undefined;
  return [...(inWords === undefined ? values : [inWords]), line.detail].filter(Boolean).join(', ') || 'answered';
}

const debuggerOf = ({ debugger: attached }) => (attached === null ? 'debugger not told' : attached ? 'debugger attached' : 'no debugger');

const taken = (line) => {
  const { evidence } = line;
  return [evidence.launched_by, evidence.install_method, `cable ${evidence.cable}`, `${evidence.build_variant} build`,
    `${evidence.start_method} start`, debuggerOf(evidence)].join(', ');
};

/** The evidence fields of D-12, for a line that counts. */
function evidenceOf(line) {
  const { evidence } = line;
  const minutes = evidence.minutes_since_restart;
  return [
    evidence.model ?? 'model not told',
    `iOS ${evidence.os_build}`,
    `build ${evidence.runner_build}`,
    `start by ${evidence.launched_by}`,
    `cable ${evidence.cable}`,
    'no debugger',
    minutes === null ? 'time since restart not told' : `${round(minutes)} min since restart`,
  ].join(', ');
}

/** How a line that does not count was taken, for "Taken another way". */
function howTaken(line) {
  if (line.evidence.environment === 'simulator') return 'simulator, not evidence';
  if (line.source === 'owner') return 'the owner saw';
  if (line.source === 'mac') return 'read on the Mac';
  return taken(line);
}

/** The part a line answers, or its command when it has none. */
const partOf = (line) => line.part ?? line.cmd;
/** An `error` or a `refused` tells that the question was asked, not what the answer is. */
const isAnswer = (line) => line.status !== 'error' && line.status !== 'refused';

/** The last line for each key, in the order in which the keys came up. */
function lastBy(lines, keyOf) {
  const last = new Map();
  for (const line of lines) last.set(keyOf(line), line);
  return [...last.values()];
}

/** Which of a row's own parts no line answers. A line that only leads up to an answer stands under its part and does not fill it. */
const missingOf = ({ parts, last, fills }) => parts.filter(({ part, by }) => by === 'runner' && !last.some((line) => line.part === part && fills(line))).map(({ part }) => part);

/** What the answers of a row say in its one cell, and which of its parts nobody took. */
function answerOf(context) {
  const { last, words } = context;
  return withMissing(last.map((line) => `${partOf(line)}: ${said(line, words)}`), context);
}

function withMissing(filled, context) {
  if (filled.length === 0) return NOT_CHECKED;
  const missing = missingOf(context);
  return [...filled, ...(missing.length > 0 ? [`${NOT_CHECKED}: ${missing.join(', ')}`] : [])].join('; ');
}

/** The lines for each part a row needs, and for each answer that belongs to no named part. */
function detailsOf({ parts, last, others, words, fills = () => true }) {
  const shownBy = (line) => `- ${partOf(line)}: ${cell(said(line, words))} (${evidenceOf(line)})`;
  const named = parts.flatMap(({ part, by }) => {
    if (by === 'mac' || by === 'owner') {
      const line = others.findLast((other) => other.source === by && other.part === part && isAnswer(other) && other.evidence.environment === 'device');
      return `- ${part}: ${line ? `${by === 'mac' ? 'read on the Mac' : 'the owner saw'}, ${cell(said(line, words))}` : NOT_CHECKED}`;
    }
    const lines = last.filter((line) => line.part === part);
    return [...lines.map(shownBy), ...(lines.some(fills) ? [] : [`- ${part}: ${NOT_CHECKED}`])];
  });
  return [...named, ...last.filter((line) => !parts.some(({ part }) => part === line.part)).map(shownBy)];
}

/** A line of a table with so many cells, and the lines at its head. */
const tableLine = (cells, width) => `| ${[...cells, ...Array(width - cells.length).fill('')].map(cell).join(' | ')} |`;
const tableHead = (names) => [tableLine(names, names.length), `|${'---|'.repeat(names.length)}`];

/** The four ways in which S4 reads a tree. A read with no depth is a whole one. */
const READS = [['public', undefined], ['private', undefined], ['private', 12], ['private', 4]];
const isRead = (line, [mode, depth]) => line.value.mode === mode && line.value.max_depth === depth;
const readTime = ({ durations_ms: times }) => `median ${ms(median(times))}, 90th percentile ${ms(percentile90(times))}`;

/** The whole reads of each app in one cell. The bounded ones stand in the table below only. */
function readsAnswer(context) {
  const filled = context.parts.flatMap(({ part }) => {
    const whole = READS.slice(0, 2).flatMap((way) => {
      const line = context.last.find((read) => read.part === part && isRead(read, way));
      if (!line) return [];
      const { projected_tokens_estimate: tokens } = line.value;
      return `${way[0]} ${line.status === 'value' ? `${readTime(line.value)}, projected tokens (estimate) ${tokens}` : said({ ...line, value: {} })}`;
    });
    return whole.length > 0 ? `${part}: ${whole.join(', ')}` : [];
  });
  return withMissing(filled, context);
}

/** S4's table: a line for each app, call and depth, and the fixture's big screen in a block of its own. */
function readsTable({ parts, last }) {
  const head = ['Call', 'Depth', 'Reads', 'Median', '90th percentile', 'Nodes', 'Depth seen', 'Bytes', 'Projected tokens (estimate)'];
  const line = (cells) => tableLine(cells, head.length + 1);
  const lines = ({ part }) => {
    const reads = last.filter((read) => read.part === part);
    if (reads.length === 0 && part !== 'eager') return line([part, NOT_CHECKED]);
    return READS.map((way) => {
      const read = reads.find((one) => isRead(one, way));
      const name = [part, way[0], way[1] ?? 'all'];
      if (!read) return line([...name, NOT_CHECKED]);
      if (read.status !== 'value') return line([...name, said({ ...read, value: {} })]);
      const { durations_ms: times, node_count: nodes, max_depth_seen: depth, bytes, projected_tokens_estimate: tokens } = read.value;
      return line([...name, times.length, ms(median(times)), ms(percentile90(times)), nodes, depth, bytes ?? 'not told', tokens]);
    });
  };
  const table = (name, those) => [...tableHead([name, ...head]), ...those.flatMap(lines)];
  return [
    ...table('App', parts.filter(({ part }) => part !== 'eager')),
    '',
    'The screen of 600 rows in the fixture, `fixture:eager`:',
    '',
    ...table('Screen', parts.filter(({ part }) => part === 'eager')),
  ];
}

const screenshot = ({ encoding, durations_ms: times }) => `${encoding} screenshot median ${ms(median(times))}`;

/** A screenshot answers S9 only beside a public full read of the screen it was taken of. */
function screenshotAnswer({ last, counting }) {
  const shots = last.filter((line) => line.status === 'value' && isOfItsRow(line));
  const screen = shots.at(-1)?.value.screen;
  const read = counting.findLast((line) => line.cmd === 'read_series' && line.status === 'value' && line.value.target === `fixture:${screen}` && line.value.mode === 'public');
  if (!read) return NOT_CHECKED;
  const there = shots.filter((line) => line.value.screen === screen).map((line) => screenshot(line.value));
  return `screen ${screen}: ${there.join(', ')}, public full read median ${ms(median(read.value.durations_ms))}`;
}

const counted = (number, one, many = `${one}s`) => `${number} ${number === 1 ? one : many}`;

/** Only our own two pages have a link that must be there. */
function webContent({ web_content_present: isThere, expected_link_found: isFound, links, text_fields: fields, static_texts: texts }, { detail, source }) {
  return [
    isThere ? 'web content in the tree' : 'no web content in the tree',
    ...(isFound === undefined ? [] : [`the known link ${isFound ? 'found' : 'not found'}`]),
    counted(links, 'link'), counted(fields, 'text field'), counted(texts, 'text'),
    ...(detail === 'no_heading' && source === 'journal' ? ['collected later, so nobody knows whether Safari fetched the page'] : []),
  ].join(', ');
}

function stableKey({ row, same_key: isSame, key_before: before, key_after: after }) {
  return `${isSame ? 'yes' : 'no'}, row ${row} has the key ${before} before and ${isSame ? '' : `${after} `}after`;
}

const byCall = (gesture, route) => `${gesture} by the ${route} call`;
const isSeries = (line) => line.cmd === 'act_series' && isOfItsRow(line);

const signalsOf = ({ signals }) => LOCK_SIGNALS.map((signal) => `${signal} ${signals[signal]}`).join(', ');
const sayLocked = ({ signals }) => LOCK_SIGNALS.filter((signal) => signals[signal] === 'locked');
/** Which signals said that the phone was locked while a reading was taken. */
const lockedBy = ({ lock_signal: state, signals }) => {
  const names = sayLocked({ signals }).join(' and ');
  if (names === '') return 'no lock signal';
  return state === 'locked' ? `locked by ${names}` : `not sure to be locked, because only ${names} said so`;
};
/** What a wait ended with that did not reach its state. The signals can say locked without a proof of it. */
const notReached = (value) => (value.until === 'locked' && sayLocked(value).length > 0 ? lockedBy(value) : `not ${value.until}`);
const treeSize = (nodes) => (nodes === null ? 'not readable' : counted(nodes, 'node'));

/** How long a wait for the lock signal took, and what each signal said at its end. `unseen` stands for one that never came. */
function waited(value, wanted, unseen) {
  const { reached: isReached, seconds, first_signal: first, protected_data_notified: isNotified } = value;
  return `${isReached ? `${wanted} after ${round(seconds)} s` : unseen}${first ? `, first by ${first}` : ''}: ${signalsOf(value)}${
    isNotified ? ', and iOS said so of protected data' : ''}`;
}

/** What each S10 command found out, by its name. */
const LOCKED = {
  lock_probe: (value) => (value.until
    ? waited(value, value.until, `${notReached(value)} within ${value.timeout_s} s`)
    : `${value.lock_signal}: ${signalsOf(value)}, user presence ${value.user_presence.replace(/_/g, ' ')}`),
  lock_now: (value) => waited(value, 'locked', 'no lock signal came after the press'),
  read_while_locked: (value) => `SpringBoard ${treeSize(value.springboard_nodes)}, the app ${treeSize(value.app_nodes)}, ${lockedBy(value)}`,
  wake: (value) => [
    { none: 'not woken', unknown: 'not told whether it woke' }[value.woke_by] ?? `woken by ${value.woke_by}`,
    `SpringBoard ${treeSize(value.nodes_before)} before and ${treeSize(value.nodes_after)} after`,
    `simulateUserPresent ${value.user_present}`, lockedBy(value)].join(', '),
};

/** What each S3 command found out, by its name. A step stands here only when its command never came to its end. */
const SESSION = {
  session_probe: (value) => ['shared_session', 'invalidation_handler', 'background_assertion', 'automation_mode', 'device_automation_mode']
    .map((name) => `${name.replace(/_/g, ' ')} ${value[name]}`).join(', '),
  session_cycle: ({ times, survived, reads_after: reads }) => `closed and opened again ${times} times, survived ${survived}, read after ${reads}`,
  invalidation_watch: ({ seconds, fired: hasFired, seconds_to_fire: after, can_read_after: canRead }) => (
    `the session ${hasFired ? `ended after ${round(after)} s` : `did not end within ${seconds} s`}, and ${canRead ? 'a' : 'no'} read worked afterwards`),
  evidence: ({ progress }) => `the runner ended in the step ${progress}`,
};

/** Leaves out the steps of a command after which the same command said more. What is left is where a runner ended. */
function withoutSteps(lines) {
  const attempt = ({ run, id }) => `${run} ${id}`;
  return lines.filter((line, place) => !isStep(line) || !lines.slice(place + 1).some((later) => isOfRunner(later) && attempt(later) === attempt(line)));
}

/** Whether FSB may close the session after each task, from the last counting line of `session_cycle` or of a cycle that ended the runner. */
function sessionLifetime(counting) {
  const line = counting.findLast((one) => commandOf(one) === 'session_cycle');
  if (!line) return NOT_CHECKED;
  const open = (why) => `Always open while FSB is on, because ${why}`;
  if (line.cmd === 'evidence') return open(SESSION.evidence(line.value));
  if (line.status === 'no_call_found') return open('no call closes the session and opens it again');
  if (line.status !== 'value') return NOT_CHECKED;
  const { times, survived, reads_after: reads } = line.value;
  if (survived < times || reads < times) return open(`of ${times} times the runner survived ${survived} and could read after ${reads}`);
  return times >= 10 ? `open and close per task, because the runner survived ${survived} of ${times} times and could read after each` : NOT_CHECKED;
}

/** What the app and the runner can share (D-28): a group that both are signed with, else a socket on the phone itself, else nothing. */
function sharingDesign(counting) {
  const transfers = ['share_file', 'share_key'].flatMap((cmd) => DIRECTIONS.map((direction) => (
    counting.findLast((line) => line.cmd === cmd && line.status === 'value' && line.value.direction === direction))));
  if (transfers.includes(undefined)) return NOT_CHECKED;
  const failed = transfers.filter(({ value }) => !value.matched).length;
  if (failed === 0) return 'shared group, because a file and a key matched in both directions';
  const loopback = counting.findLast((line) => line.cmd === 'loopback_test' && line.status === 'value');
  if (!loopback) return NOT_CHECKED;
  const why = `because ${failed} of 4 transfers did not match`;
  return loopback.value.reached ? `Loopback, ${why} and the app reached the runner that way` : `None, ${why} and the app did not reach the runner over loopback`;
}

/** The ways of the pairing code to the runner, the best first (D-28). No command tries `link`, because the host has no link scheme (D-44). */
const ROUTES = ['shared', 'link', 'loopback'];

function pairingRoute(counting) {
  const hasArrived = (route) => counting.some(({ cmd, status, value }) => cmd === 'pairing_route' && status === 'value' && value.route === route && value.matched);
  const route = ROUTES.find(hasArrived);
  return route ? `${route}, because a token arrived by it` : NOT_CHECKED;
}

/** What Phase 3 builds on, each with its row, and with what names it from the counting lines. */
const CHOICES = [
  ['Sharing design', 'S12', sharingDesign],
  ['Pairing-code route', 'S1', pairingRoute],
  ['Session lifetime', 'S3', sessionLifetime],
];

/** What each S7 command found out, by its name. */
const ACTED = {
  // The line of S10 that fills the cell of the lock key.
  lock_now: LOCKED.lock_now,
  act_series: ({ gesture, target, route, landed, times }) => `${gesture} on ${target} by the ${route} call: landed ${landed} of ${times}`,
  multi_point_path: ({ points, zonesVisited }) => `went through ${zonesVisited} of ${counted(points, 'zone')}`,
  press_key: ({ landed, proof }) => {
    if (proof === 'none') return 'sent, effect not seen';
    return landed === 1 ? `landed, seen by ${proof}` : `not landed, looked for by ${proof}`;
  },
};

/**
 * The pairs of one gesture and one route that reach the bar on every target (D-21), or null when no pair was counted on all
 * of them. Two pairs that share the targets are no tap path, and a call that is not there has no count.
 */
export function tapPaths(lines, bar = S7_BAR) {
  const counts = lines.filter((line) => isSeries(line) && line.status === 'value');
  const pairs = Object.entries(GESTURES).flatMap(([gesture, { routes }]) => routes.map((route) => ({ name: byCall(gesture, route), gesture, route })));
  const whole = pairs.map(({ name, gesture, route }) => ({
    name,
    counts: bar.targets.map((target) => counts.findLast(({ value }) => value.gesture === gesture && value.route === route && value.target === target)),
  })).filter((pair) => !pair.counts.includes(undefined));
  if (whole.length === 0) return null;
  return whole.filter((pair) => pair.counts.every(({ value }) => value.times === bar.times && value.landed >= bar.landed)).map(({ name }) => name);
}

function tapPathLine(lines) {
  const met = tapPaths(lines);
  const words = met === null ? NOT_CHECKED : met.length === 0 ? 'no' : `yes, ${met.join(' and ')}`;
  return `one tap path, ${S7_BAR.landed} of ${S7_BAR.times} on all four targets: ${words}`;
}

function actsAnswer(context) {
  const { last, words } = context;
  if (last.length === 0) return NOT_CHECKED;
  return withMissing([tapPathLine(last), ...last.map((line) => (isSeries(line) && line.status === 'value' ? said(line, words) : `${partOf(line)}: ${said(line, words)}`))], context);
}

/** S7's table: a line for each gesture, target and call. The path, the keys and whatever else stands under the row come below it. */
function actsTable({ parts, last, others, words }) {
  const isInTable = (part) => Object.hasOwn(GESTURES, part.replace(/_private$/, ''));
  const head = ['Gesture', 'Target', 'Call', 'Landed', 'Mean', 'Slowest', 'Slowest proof'];
  const cells = Object.entries(GESTURES).flatMap(([gesture, { targets, routes }]) => targets.flatMap((target) => routes.map((route) => {
    const line = last.findLast((one) => isSeries(one) && one.value.gesture === gesture && one.value.target === target && one.value.route === route);
    if (!line) return [gesture, target, route, NOT_CHECKED];
    if (line.status !== 'value') return [gesture, target, route, said({ ...line, value: {} })];
    const { landed, times, mean_ms: mean, max_ms: slowest, max_proof_ms: proof } = line.value;
    return [gesture, target, route, `${landed} of ${times}`, ...[mean, slowest, proof].map((time) => (time === undefined || time === null ? 'not told' : ms(time)))];
  })));
  return [
    ...tableHead(head),
    ...cells.map((line) => tableLine(line, head.length)),
    '',
    `- ${tapPathLine(last)}`,
    ...detailsOf({ parts: parts.filter(({ part }) => !isInTable(part)), last: last.filter((line) => !isSeries(line)), others, words }),
  ];
}

const EIGHT_HOURS_S = 28_800;
/** The windows of S8. The last is a run of its own: the process has been idle for a night, whatever the phone's last restart. */
const WINDOWS = ['early', 'between', 'late', 'after_eight_hours'];
const windowOfLine = ({ part, evidence }) => (
  part === 'after_eight_hours' && evidence.process_age_s >= EIGHT_HOURS_S ? part : windowOf(evidence.minutes_since_restart));
const FIELD_SCRIPTS = FIELDS.flatMap((field) => Object.keys(SCRIPTS).map((script) => `${field}/${script}`));
/** iOS takes no typed Hangul or emoji in a secure field, so these two stand on a line of their own. */
const PASTE_ONLY = ['secure/korean', 'secure/emoji'];

/** What the counting cells of S8 say for each window that has some: by field and script, which methods were exact and which not. */
function typedIn(counting) {
  const cells = counting.filter((line) => line.row === 'S8' && line.cmd === 'type_cell' && line.status === 'value' && line.value.script !== 'marker');
  return [...WINDOWS, 'unknown'].flatMap((window) => {
    const those = cells.filter((line) => windowOfLine(line) === window).map((line) => line.value);
    if (those.length === 0) return [];
    const held = (place) => METHODS.flatMap((method) => those.findLast((one) => one.method === method && `${one.field}/${one.script}` === place) ?? []);
    const by = Object.fromEntries(FIELD_SCRIPTS.map((place) => {
      const [exact, others] = [true, false].map((isExact) => held(place).filter((one) => one.exact === isExact).map(({ method }) => method));
      return [place, { exact, others }];
    }));
    const undelivered = FIELD_SCRIPTS.filter((place) => by[place].exact.length === 0);
    const failed = undelivered.filter((place) => by[place].others.length > 0);
    return { window, by, failed, open: undelivered.length - failed.length };
  });
}

/** A run that was cut short leaves cells that nobody answered. They are no texts that arrived wrong. */
const notChecked = (open) => (open > 0 ? `, ${open} ${NOT_CHECKED}` : '');

const typedBy = ({ exact, others }) => exact.join(', ') || (others.length > 0 ? `not exact by ${others.join(', ')}` : NOT_CHECKED);

/** How many of the sixteen cells some method delivered, for each window. */
function typedAnswer({ parts, counting }) {
  const windows = typedIn(counting);
  if (windows.length === 0) return NOT_CHECKED;
  const missing = parts.filter(({ part, by }) => by === 'runner' && !windows.some(({ window }) => window === part)).map(({ part }) => part);
  return [
    ...windows.map(({ window, by, failed, open }) => {
      const exact = FIELD_SCRIPTS.filter((place) => by[place].exact.length > 0).length;
      return `${window}: ${exact} of ${FIELD_SCRIPTS.length} exact${failed.length > 0 ? `, not exact ${failed.join(', ')}` : ''}${notChecked(open)}`;
    }),
    ...(missing.length > 0 ? [`${NOT_CHECKED}: ${missing.join(', ')}`] : []),
  ].join('; ');
}

/** The matrix of one window with what no method delivered below it. */
function typedMatrix({ window, by, failed, open }) {
  const scripts = Object.keys(SCRIPTS);
  return [
    `${window}:`,
    '',
    ...tableHead(['Field', ...scripts]),
    ...FIELDS.map((field) => tableLine([field, ...scripts.map((script) => typedBy(by[`${field}/${script}`]))], scripts.length + 1)),
    '',
    `- exact by no method: ${failed.filter((place) => !PASTE_ONLY.includes(place)).join(', ') || 'none'}${notChecked(open)}`,
    `- iOS drops typed Hangul and emoji in a secure field, and only a paste delivers them: ${PASTE_ONLY.map((place) => `${place}: ${typedBy(by[place])}`).join('; ')}`,
  ];
}

/** S8's matrices, and below them the runs, the marker, what kept a method from its text, and what the Mac read. */
function typedTables({ parts, last, others, counting, words }) {
  const windows = typedIn(counting);
  const names = [...WINDOWS, ...(windows.some(({ window }) => window === 'unknown') ? ['unknown'] : [])];
  const cells = last.filter((line) => line.cmd === 'type_cell' && line.value.script !== 'marker');
  const told = {};
  for (const { status, detail, value } of cells) {
    const outcome = status === 'value' ? `${value.exact ? '' : 'not '}exact` : status.replace(/_/g, ' ');
    const what = [`${value.method}: ${outcome}`, detail].filter(Boolean).join(', ');
    if (status !== 'value' || detail !== null) told[what] = (told[what] ?? 0) + 1;
  }
  const asked = cells.filter(({ value }) => typeof value.paste_prompt === 'boolean');
  const matrices = names.map((name) => {
    const window = windows.find((one) => one.window === name);
    return window ? typedMatrix(window) : [`${name}: ${NOT_CHECKED}`];
  });
  const below = [
    ...Object.entries(told).map(([what, number]) => `- ${what}, in ${counted(number, 'cell')}`),
    ...(asked.length > 0 ? [`- paste: iOS asked first in ${asked.filter(({ value }) => value.paste_prompt).length} of ${counted(asked.length, 'cell')}`] : []),
    ...detailsOf({ parts: parts.filter(({ by }) => by !== 'runner'), last: last.filter((line) => !cells.includes(line)), others, words }),
  ];
  return [...matrices, ...(below.length > 0 ? [below] : [])].flatMap((lines, index) => (index === 0 ? lines : ['', ...lines]));
}

/** What each S8 command found out, by its name. */
const TYPED = {
  type_cell: ({ field, script, method, exact }) => (
    script === 'marker' ? `the marker for the log was typed${exact ? '' : ', but not'} exactly` : `${field}/${script} by ${method} ${exact ? 'exact' : 'not exact'}`),
  type_run: ({ cells, ms_per_method: times }) => [`${cells} cells`, ...Object.entries(times).map(([method, time]) => `${method} ${Math.round(time / 1000)} s`)].join(', '),
};

/** What each S16 command found out, by its name. */
const FRONT_APP = {
  front_app: ({ expect: wanted, route, matches, ms_to_first_correct: after, reported_key: given }) => (
    `${wanted} expected, ${matches ? `right by the ${route} call after ${ms(after)}` : `wrong by the ${route} call, which gave ${given}`}`),
  switch_series: ({ right, times, route, by_public_scan: scanned, max_ms: slowest, cases, left_clean: isClean }) => [
    `right ${right} of ${times} by the ${route} call${route === 'private' && scanned > 0 ? ` (${counted(scanned, 'switch', 'switches')} by the public scan)` : ''}${
      slowest === null ? '' : `, the slowest after ${ms(slowest)}`}: ${
      Object.entries(cases).map(([name, one]) => `${name} ${one.right} of ${one.times}`).join(', ')}`,
    ...(isClean ? [] : ['the screen was not left clean']),
  ].join(', '),
  launch_app: ({ app, route, opened, open_ms: after }) => `${app} ${opened ? 'opened' : 'not opened'} by the ${route} call${opened ? ` after ${ms(after)}` : ''}`,
  app_list_probe: ({ listed, known_listed: known }) => `${counted(listed, 'app')} listed, ${known} of the known ones among them`,
  probe_cost: ({ ids, make_ms: making, scan_ms: scanning, made_before: before }) => `${ids} ids: ${ms(making)} to make them after ${before} others, ${ms(scanning)} to scan`,
};

/** An answer that came back on a notification, and the word alone when it was neither of the two actions. */
function replied({ action, on_main_thread: isMain, arrived_during_xcuitest_call: isDuring, seconds_post_to_answer: after }) {
  if (action !== 'ALLOW' && action !== 'DECLINE') return [action];
  return [`${action} after ${round(after)} s on ${isMain ? 'the main' : 'another'} thread`, `${isDuring ? 'during' : 'outside'} an XCUITest call`];
}
const inFront = ({ reported_key: key }) => (key === undefined ? [] : [`${key} in front`]);
const onOrOff = (names) => Object.entries(names).map(([name, isOn]) => `${name} ${isOn ? 'on' : 'off'}`);

/** What each S11 command found out, by its name. */
const APPROVED = {
  notify_authorize: ({ authorization, alerts, banners, lock_screen: lockScreen, in_list: list }) => [
    `notifications ${authorization.replace(/_/g, ' ')}`, ...onOrOff({ alerts, banners, 'lock screen': lockScreen, list })].join(', '),
  notify_post: () => 'posted with two actions',
  notify_wait: (value) => [...replied(value), ...(value.action === 'ALLOW' || value.action === 'DECLINE' ? inFront(value) : [])].join(', '),
  notify_timed: (value) => (value.action === 'ALLOW' || value.action === 'DECLINE'
    ? [`${value.action} after ${round(value.seconds_post_to_answer)} s`, ...inFront(value), ...(value.lock_signal ? [`lock signal ${value.lock_signal}`] : [])].join(', ') : value.action),
  notify_own_tree: ({ element_type: type, identifier, child_count: children, node_count: nodes, button_count: buttons }) => [
    `element type ${type}`, `identifier ${identifier}`, counted(children, 'child', 'children'), counted(nodes, 'node'), counted(buttons, 'button')].join(', '),
  notify_stale: ({ action, on_main_thread: isMain }) => `answered from Notification Center after the delegate was set again: ${action}${
    action === 'none' ? '' : ` on ${isMain ? 'the main' : 'another'} thread`}`,
};

const stayedOpen = ({ closed: isClosed }) => (isClosed ? [] : ['stayed open']);
/** What each S17 command found out, by its name. */
const TOUCHED = {
  surface_read: (value) => [
    ...(value.present ? ['present', counted(value.node_count, 'node'), counted(value.button_count, 'button'), `in the tree of ${value.owned_by}`] : ['not in any tree']),
    ...stayedOpen(value)].join(', '),
  surface_touch: (value, { detail }) => [
    value.changed ? 'the touch changed it' : detail === 'control_absent' ? 'nothing to touch' : 'the touch did not change it', ...stayedOpen(value)].join(', '),
  interruption_auto_press: (value) => [
    `with its handler on XCTest pressed ${value.signin_pressed} on the sign-in alert and ${value.calendar_pressed} on the calendar prompt`, ...stayedOpen(value)].join(', '),
};

const HALVES = { surface_read: 'reading', surface_touch: 'touch' };

/** One entry for each surface, with what the reading and the touch of it came to. */
function surfacesAnswer(context) {
  const { parts, last, words } = context;
  const filled = parts.flatMap(({ part }) => {
    const lines = last.filter((line) => line.part === part);
    if (!lines.some(({ cmd }) => Object.hasOwn(HALVES, cmd))) return lines.map((line) => `${part}: ${said(line, words)}`);
    return `${part}: ${Object.entries(HALVES).map(([cmd, half]) => {
      const line = lines.find((one) => one.cmd === cmd);
      return line ? said(line, words) : `${half} ${NOT_CHECKED}`;
    }).join(', ')}`;
  });
  return withMissing(filled, context);
}

// S1, S2, S13 and S14: how long a runner lives, its socket, and what that costs the phone.

const ageOf = ({ evidence }) => evidence.process_age_s;
const byAge = (lines) => [...lines].sort((a, b) => ageOf(a) - ageOf(b));
/** From the first of these lines to the last, in hours, by the clock of the runner. `at` says only when a line was written. */
const hoursOf = (lines) => (ageOf(lines.at(-1)) - ageOf(lines[0])) / 3600;
/** The longest time between two neighbours of these lines in seconds, or null when there are no two. */
const longestGap = (lines) => (lines.length < 2 ? null : Math.max(...lines.slice(1).map((line, index) => ageOf(line) - ageOf(lines[index]))));
const span = (seconds) => (seconds >= 3600 ? `${round(seconds / 3600)} h` : `${round(seconds)} s`);
const amount = (bytes, unit, one) => (bytes === null || bytes === undefined ? 'not told' : `${round(bytes / one)} ${unit}`);
const gigabytes = (bytes) => amount(bytes, 'GB', 1e9);
const megabytes = (bytes) => amount(bytes, 'MB', 1e6);
const percent = (level) => (level === null || level === undefined ? 'not told' : `${round(level * 100)} %`);
/** What the runner's container holds. `Library` has the caches in it. */
const container = ({ tmp_bytes: tmp, library_bytes: library, documents_bytes: documents }) => megabytes(tmp + library + documents);
/** The highest heat that these lines tell of. */
const highestHeat = (lines) => {
  const told = lines.flatMap(({ value }) => [value.thermal_state, value.max_thermal_state]).map((state) => THERMAL_STATES.indexOf(state));
  return THERMAL_STATES[Math.max(...told)] ?? 'not told';
};

/** Those of these lines whose run began last. What `collect` brought stands at the end of its file, whatever its run. */
function ofLastRun(those, lines) {
  const began = new Map();
  lines.forEach(({ run }, place) => began.has(run) || began.set(run, place));
  const last = Math.max(...those.map(({ run }) => began.get(run)));
  return those.filter(({ run }) => began.get(run) === last);
}

/** The lines of the last round of a command that takes samples, in the order of the runner's clock: what counts of it. */
function lastRound({ lines, counting }, command) {
  const { row, part } = COMMANDS[command];
  const those = counting.filter((line) => line.row === row && line.part === part && commandOf(line) === command);
  const last = ofLastRun(those, lines).at(-1);
  return byAge(those.filter(({ run, id }) => run === last.run && id === last.id));
}

const pings = ({ sent, answered, max_gap_ms: gap, reconnects }) => (
  `${answered} of ${sent} pings answered, longest time without an answer ${span(gap / 1000)}, ${counted(reconnects, 'reconnect')}`);

/** What the runner noticed of an alert before its first hello. */
function alertRecord({ seen: isSeen, seconds_visible: seconds, wire_state: state, looks, names_local_network: isNamed }) {
  if (!isSeen) return `no alert in ${counted(looks, 'look')}`;
  const names = { true: ' that names the local network', false: ' that does not name the local network in English' }[isNamed] ?? '';
  return `an alert${names}, on the screen for ${round(seconds)} s while the socket was ${state}`;
}

/** What each of their commands found out, by its name. */
const LIVED = {
  alive_sample: (value) => `alive, ${megabytes(value.footprint_bytes)} of memory, heat ${value.thermal_state}${value.sent === undefined ? '' : `, ${pings(value)}`}`,
  background_survival: ({ seconds, samples, max_gap_ms: gap, alive_at_end: isAlive, background_for_s: since }) => (
    `${isAlive ? 'alive' : 'no read worked any more'} after ${seconds} s behind the fixture, ${counted(samples, 'sample')}, longest gap ${round(gap / 1000)} s, ${Math.round(since)} s since it left the front`),
  battery_sample: ({ battery_level: level, battery_state: state, thermal_state: heat }) => `battery ${percent(level)}, ${state}, heat ${heat}`,
  call_closed_app: ({ snapshot_error: error, issues }) => `survived a call into a closed app, which gave ${error === 'none' ? 'no error' : error} and ${counted(issues, 'issue')}`,
  local_network_alert: alertRecord,
  long_run: (value) => `${endedBy(value)}, ${pings(value)}`,
  loop_ten_minutes: ({ rounds, landed }) => `${landed} of ${counted(rounds, 'tap')} landed`,
  pairing_route: ({ route, matched }) => `a token ${matched ? 'arrived' : 'did not arrive'} by ${route}`,
  ping_hold: pings,
  storage_sample: (value) => `free ${gigabytes(value.free_bytes)}, container ${container(value)}`,
  wire_report: ({ connect_ms: after, dials, reconnects, last_close_code: code }) => [
    `connected after ${ms(after)}`, counted(dials, 'dial'), counted(reconnects, 'reconnect'), ...(code === null ? [] : [`last close code ${code}`])].join(', '),
  wrong_pin_check: ({ refused: isRefused }) => `a certificate with another pin was ${isRefused ? 'refused' : 'TAKEN'}`,
};
const inLife = (value, { cmd }) => LIVED[cmd]?.(value);

const endedBy = ({ ended_by: by }) => `ended by ${by === 'stop' ? 'a stop' : 'its schedule'}`;

/**
 * How many of the samples of one part were answered, and the longest time between two of them, in the last run that counts.
 * An earlier one in the same part stands behind it: a runner that the part ended is not made up for by the next one.
 */
function samplesOf(part, { lines, counting }) {
  const runs = new Set(counting.map(({ run }) => run));
  // A command that never went out names no run. It was meant for the runner that had said hello last.
  let latest = null;
  const asked = lines.flatMap((line) => {
    if (line.cmd === 'hello' && isOfRunner(line)) latest = line.run;
    const isSample = line.row === 'S2' && line.part === part && line.cmd === 'alive_sample' && runs.has(line.run ?? latest);
    return isSample ? [{ ...line, run: line.run ?? latest, isAnswer: counting.includes(line) }] : [];
  });
  const rounds = [];
  for (let left = asked; left.length > 0;) {
    const those = ofLastRun(left, lines);
    // Behind the last one only a runner that was asked: where nothing was sent, none of them ended.
    if (rounds.length === 0 || those.some(({ detail }) => detail !== 'not_sent')) rounds.push(those);
    left = left.filter((line) => !those.includes(line));
  }
  if (rounds.length === 0) return null;
  const answeredOf = (those) => byAge(those.filter((line) => line.isAnswer));
  return {
    line: answeredOf(rounds[0]).at(-1) ?? counting.findLast(({ run }) => run === rounds[0][0].run),
    text: rounds.map((those) => {
      const answered = answeredOf(those);
      const sent = new Set(those.filter(({ detail }) => detail !== 'not_sent').map(({ id }) => id)).size;
      const unsent = those.filter(({ detail }) => detail === 'not_sent').length;
      const gap = longestGap(answered);
      return [
        `${answered.length} of ${sent} samples answered`,
        ...(gap === null ? [] : [`longest gap ${span(gap)}`]),
        ...(unsent > 0 ? [`and ${unsent} more not sent, because no runner was there`] : []),
      ].join(', ');
    }).join(', after an earlier runner with '),
  };
}

/** A timer of the runner that came this late says that its process stood still, or the whole phone. */
const STOOD_STILL_MS = 10_000;

/** What is known of the end of a long run. Without a closing line the last sample and the Mac tell what they can. */
function endOfRun(night, { lines }) {
  const closing = night.find(({ cmd }) => cmd === 'long_run');
  if (closing) return endedBy(closing.value);
  const last = night.findLast(({ cmd }) => cmd === 'alive_sample');
  const { run, id } = last;
  const end = lines.findLast((line) => line.cmd === 'mac:connection' && line.run === run && line.id === id);
  const isLast = end && !lines.some((line) => line.run === run && line.source === 'socket' && line.at > end.at);
  const why = last.value.session_open === false ? 'the automation session had ended' : isLast && {
    closed: 'its connection was closed last, as by a process that ended',
    silent: 'its connection fell silent last, as with a runner that stands still or a phone out of reach',
  }[end.detail];
  return `no closing line${why ? `, and ${why}` : ''}`;
}

function longRunCell(context) {
  const night = lastRound(context, 'long_run');
  const samples = night.filter(({ cmd }) => cmd === 'alive_sample');
  if (samples.length === 0) return null;
  const late = Math.max(...night.map(({ value }) => value.max_late_ms ?? 0));
  const [first, last] = [samples[0], samples.at(-1)].map(({ value }) => value);
  const asleep = (last.wall_ms - first.wall_ms) / 1000 - (last.uptime_s - first.uptime_s);
  return {
    line: night.at(-1),
    text: [
      ...(samples.length === 1 ? ['one sample only'] : [`${round(hoursOf(samples))} h from the first sample to the last`, `longest gap ${span(longestGap(samples))}`]),
      ...(asleep >= 60 ? [`the phone asleep for ${span(asleep)} of it`] : []),
      `${endOfRun(night, context)}${late >= STOOD_STILL_MS ? `, and the runner stood still for ${span(late / 1000)}` : ''}`,
    ].join(', '),
  };
}

/** The storage before and after the night, in the runner that lived through it. What a later runner found stands beside it (D-20). */
function storageCell(context) {
  const { lines, counting } = context;
  const those = counting.filter((line) => line.row === 'S2' && line.cmd === 'storage_sample');
  if (those.length === 0) return null;
  const [night] = lastRound(context, 'long_run');
  const ofNight = those.filter(({ run }) => run === night?.run);
  const latest = byAge(ofLastRun(those, lines));
  const samples = ofNight.length > 0 ? byAge(ofNight) : latest;
  const [first, last, later] = [samples[0], samples.at(-1), latest.at(-1)];
  const isAfterLoop = counting.some((line) => line.cmd === 'loop_ten_minutes' && line.run === later.run && ageOf(line) <= ageOf(later));
  const text = [
    samples.length === 1
      ? `${LIVED.storage_sample(first.value)}, and no second sample`
      : `free ${gigabytes(first.value.free_bytes)} before and ${gigabytes(last.value.free_bytes)} after, container ${container(first.value)} before and ${container(last.value)} after, ${span(ageOf(last) - ageOf(first))} apart`,
    ...(later.run === first.run ? [] : [`and ${isAfterLoop ? 'after the ten-minute loop' : 'in a later start'} ${LIVED.storage_sample(later.value)}`]),
  ].join(', ');
  return { line: last, text };
}

/** The battery over a round of samples, and the highest heat in it. Two samples make a rate, unless the phone was on power. */
function costOf(those) {
  const samples = those.filter(({ cmd, value }) => cmd === 'battery_sample' && typeof value.battery_level === 'number');
  if (samples.length < 2) return null;
  const levels = [samples[0], samples.at(-1)].map(({ value }) => value.battery_level);
  const onPower = samples.filter(({ value }) => value.battery_state !== 'unplugged').length;
  const hours = hoursOf(samples);
  const rate = onPower > 0 ? `no rate, because the phone was on power in ${onPower} of ${samples.length} samples`
    : `${round(((levels[0] - levels[1]) * 100) / hours)} % per hour, from ${percent(levels[0])} to ${percent(levels[1])} in ${round(hours)} h`;
  return { line: samples.at(-1), text: `${rate}, heat at most ${highestHeat(those)}` };
}

function loopCell(context) {
  const those = lastRound(context, 'loop_ten_minutes');
  const closing = those.find(({ cmd }) => cmd === 'loop_ten_minutes');
  if (!closing) return null;
  const cost = costOf(those)?.text ?? `no rate, because the phone did not tell its battery, heat at most ${highestHeat(those)}`;
  return { line: closing, text: `${cost}, ${LIVED.loop_ten_minutes(closing.value)}` };
}

/** The cell of the part that a command fills by itself, from its last counting line. */
function lastCell({ counting }, cmd) {
  const { row, part } = COMMANDS[cmd];
  const line = counting.findLast((one) => one.row === row && one.part === part && one.cmd === cmd);
  return line ? { line, text: said(line, inLife) } : null;
}

function holdCell(context) {
  const night = lastRound(context, 'long_run');
  const line = night.findLast(({ value }) => value.sent !== undefined);
  return line ? { line, text: `${pings(line.value).replace(', ', `, every ${line.value.ping_s} s, `)}, over ${round(hoursOf([night[0], line]))} h` } : null;
}

/** The cells of the rows that take several lines for one of them, by part. One without its lines is null. */
const ROUNDS = {
  S2: (context) => ({
    ...Object.fromEntries(['cable', 'app_switch', 'lock', 'low_power'].map((part) => [part, samplesOf(part, context)])),
    long_run: longRunCell(context),
    storage: storageCell(context),
    closed_app: lastCell(context, 'call_closed_app'),
  }),
  S13: (context) => ({
    connect: lastCell(context, 'wire_report'),
    wrong_pin: lastCell(context, 'wrong_pin_check'),
    hold: holdCell(context),
  }),
  S14: (context) => ({ idle: costOf(lastRound(context, 'long_run')), loop: loopCell(context) }),
};

function roundsAnswer({ cells }) {
  const filled = Object.entries(cells).filter(([, own]) => own !== null).map(([part, { text }]) => `${part}: ${text}`);
  const missing = Object.keys(cells).filter((part) => cells[part] === null);
  if (filled.length === 0) return NOT_CHECKED;
  return [...filled, ...(missing.length > 0 ? [`${NOT_CHECKED}: ${missing.join(', ')}`] : [])].join('; ');
}

function roundsDetails({ parts, cells, others, words }) {
  return parts.flatMap(({ part, by }) => {
    if (by !== 'runner') return detailsOf({ parts: [{ part, by }], last: [], others, words });
    const own = cells[part];
    return `- ${part}: ${own ? `${cell(own.text)} (${evidenceOf(own.line)})` : NOT_CHECKED}`;
  });
}

/** S13's lines. Beside what the owner saw of the alert stands what each start noticed by itself, and how it was made. */
function socketDetails(context) {
  const records = context.lines.filter((line) => isOfRunner(line) && line.cmd === 'local_network_alert' && line.status === 'value' && line.evidence.environment === 'device');
  const own = lastBy(records, taken).map((line) => `${alertRecord(line.value)} (${taken(line)})`).join(', ');
  return roundsDetails(context).map((line) => (line.startsWith('- alert: ') && own !== '' ? `${line}; the runner's own record: ${cell(own)}` : line));
}

/** The six starts of S1, each by the labels that tell it from the others. */
const byIcon = (variant) => (start) => start.launched_by === 'icon' && start.install_method === 'devicectl-install' && start.cable === 'detached' && start.build_variant === variant;
const STARTS = [
  ['start by icon, default build', byIcon('default')],
  ['start by icon, embedded build', byIcon('embedded')],
  ['start by icon, installed by Xcode', ({ launched_by: by }) => by === 'icon-xcode-installed'],
  ['start from the Mac, cable in', ({ launched_by: by, cable }) => by === 'devicectl-launch' && cable === 'attached'],
  ['start from the Mac over Wi-Fi', ({ launched_by: by, cable }) => by === 'devicectl-launch' && cable === 'detached'],
  ['start by link', ({ launched_by: by }) => by === 'link'],
];

function startsDetails(context) {
  const { lines, counting, parts, last } = context;
  const starts = STARTS.map(([name, isSuch]) => {
    const those = lines.filter(({ cmd, part, evidence }) => cmd === 'hello' && part === 'start' && evidence.environment === 'device' && isSuch(evidence));
    const came = those.filter(isOfRunner);
    const missed = those.filter(({ detail }) => detail === 'no_hello').length;
    const times = new Set(came.map(({ run }) => run)).size;
    const line = came.at(-1);
    return [
      `- ${name}: ${line ? 'said hello' : NOT_CHECKED}`,
      ...(times > 1 ? [`${times} times`] : []),
      ...(missed > 0 ? [`and no hello came in ${counted(missed, 'wait')}`] : []),
    ].join(', ') + (line ? ` (${counting.includes(line) ? evidenceOf(line) : taken(line)})` : '');
  });
  return [...starts, ...detailsOf({ ...context, parts: parts.filter(({ part }) => part !== 'start'), last: last.filter(({ cmd }) => cmd !== 'hello') })];
}

// S12: what the two apps can share.

const WAYS = { runner_to_app: 'from the runner to the app', app_to_runner: 'from the app to the runner' };
const transfer = ({ direction, matched }) => `${WAYS[direction]} ${matched ? 'matched' : 'did not match'}`;
const added = (status) => (status === 0 ? 'works' : status === null ? 'was not tried' : `fails with ${status}`);

/** What each S12 command found out, by its name. */
const SHARED = {
  share_probe: ({ container_there: isThere, default_add_status: own, shared_add_status: shared }) => (
    `the App Group is ${isThere ? '' : 'not '}there, a Keychain add ${added(own)} in the default group and ${added(shared)} in the shared one`),
  share_file: transfer,
  share_key: transfer,
  loopback_test: ({ reached, ms: after, runner_in_background: isBehind }) => (reached
    ? `the app reached the runner over loopback after ${ms(after)}, with the runner in the ${isBehind ? 'background' : 'foreground'}`
    : 'the app did not reach the runner over loopback'),
};
const inSharing = (value, { cmd }) => SHARED[cmd]?.(value);

/** What the last of these lines say, an entry for each command. A file and a key have to go both ways. */
function sharingOf(lines) {
  return Object.keys(SHARED).flatMap((cmd) => {
    const ways = SHARED[cmd] === transfer ? DIRECTIONS : [undefined];
    const found = ways.map((way) => lines.findLast((line) => line.cmd === cmd && line.value.direction === way));
    if (found.every((line) => line === undefined)) return [];
    return `${COMMANDS[cmd].part}: ${found.map((line, index) => (line ? said(line, inSharing) : `${WAYS[ways[index]]} ${NOT_CHECKED}`)).join(', ')}`;
  });
}

/** S12's lines. The build that was signed again and the one of a free Apple ID never count, so their cells say how they were taken. */
function sharingDetails(context) {
  const { parts, lines } = context;
  const isConditional = ({ by }) => by === 'conditional';
  const signedAgain = parts.filter(isConditional).map(({ part }) => {
    const those = lines.filter((line) => line.row === 'S12' && isOfItsRow(line) && isAnswer(line) && line.evidence.environment === 'device' && line.evidence.build_variant === part);
    return `- ${part}: ${those.length > 0 ? `${cell(sharingOf(those).join('; '))} (${taken(those.at(-1))})` : NOT_CHECKED}`;
  });
  return [...detailsOf({ ...context, parts: parts.filter((part) => !isConditional(part)) }), ...signedAgain];
}

/**
 * The rows whose cells need more than the last line of each part.
 * `asks`: what tells two lines of one part apart, so that both are shown. `words`: the value of an answer in words.
 * `fills`: whether a line answers its part, where some lines only lead up to an answer.
 * `answer` and `details`: the cell in the table and the lines below it, in place of `answerOf` and `detailsOf`.
 */
const CELLS = {
  S1: {
    asks: ({ route }, { cmd }) => [cmd, route],
    words: (value, line) => (line.cmd === 'alive_sample' ? `no closing line, and its last sample came ${span(ageOf(line))} after the start of the runner` : inLife(value, line)),
    details: startsDetails,
  },
  S2: { asks: (_, { cmd }) => cmd, words: inLife, answer: roundsAnswer, details: roundsDetails },
  S3: { asks: (_, { cmd }) => cmd, words: (value, { cmd }) => SESSION[cmd](value) },
  S4: { asks: ({ mode, max_depth: depth }) => [mode, depth], answer: readsAnswer, details: readsTable },
  S5: { words: webContent },
  S6: { words: stableKey },
  S7: {
    asks: ({ gesture, target, route }) => [gesture, target, route],
    words: (value, { cmd }) => ACTED[cmd]?.(value),
    answer: actsAnswer,
    details: actsTable,
  },
  S8: {
    asks: ({ field, script, method }, line) => [windowOfLine(line), field, script, method],
    words: (value, { cmd }) => TYPED[cmd]?.(value),
    answer: typedAnswer,
    details: typedTables,
  },
  S9: {
    asks: ({ encoding }) => encoding,
    words: (value) => `${screenshot(value)}, ${round(median(value.bytes))} bytes, screen ${value.screen}, private call ${value.encoded_call}${
      value.encoded_call === 'returned' ? ` after ${ms(value.encoded_ms)}` : ''}`,
    answer: screenshotAnswer,
  },
  S10: { asks: ({ until }, { cmd }) => [cmd, until], words: (value, { cmd }) => LOCKED[cmd](value) },
  S11: { asks: ({ press }, { cmd }) => [cmd, press], words: (value, { cmd }) => APPROVED[cmd](value), fills: ({ cmd }) => cmd !== 'notify_post' },
  S12: {
    asks: ({ direction }, { cmd }) => [cmd, direction],
    words: inSharing,
    answer: (context) => withMissing(sharingOf(context.last), context),
    details: sharingDetails,
  },
  S13: { asks: (_, { cmd }) => cmd, words: inLife, answer: roundsAnswer, details: socketDetails },
  S14: { asks: (_, { cmd }) => cmd, words: inLife, answer: roundsAnswer, details: roundsDetails },
  S16: { asks: ({ route, expect: wanted, app, ids }) => [route, wanted, app, ids], words: (value, { cmd }) => FRONT_APP[cmd](value) },
  S17: { asks: (_, { cmd }) => cmd, words: (value, line) => TOUCHED[line.cmd](value, line), answer: surfacesAnswer },
};

/** The five cells of one row, and what stands below the table. */
function rowOf({ id, parts }, lines, countedVariant) {
  const { asks = () => null, words, fills = () => true, answer = answerOf, details = detailsOf } = CELLS[id] ?? {};
  const keyOf = (line) => JSON.stringify([partOf(line), asks(line.value, line)]);
  const counting = lines.filter((line) => counts(line, { countedVariant }) && isAnswer(line));
  /** The part of this row that a line answers, which can stand under another row. */
  const partFor = ({ row, part }) => (row === id ? part : parts.find(({ from }) => from?.row === row && from.part === part)?.part);
  const answers = counting.filter((line) => partFor(line) !== undefined).map((line) => ({ ...line, part: partFor(line) }));
  const others = lines.filter((line) => line.row === id && !counting.includes(line));
  const context = { parts, last: lastBy(answers, keyOf), others, counting, lines, words, fills };
  context.cells = ROUNDS[id]?.(context) ?? {};
  const given = answer(context);
  const newest = Object.values(context.cells).findLast((own) => own !== null)?.line ?? answers.at(-1);
  return {
    answer: given,
    evidence: given === NOT_CHECKED ? '' : evidenceOf(newest),
    otherWay: lastBy(others, (line) => `${howTaken(line)} ${keyOf(line)}`).map((line) => `${howTaken(line)}: ${partOf(line)}: ${said(line, words)}`).join('; '),
    details: details(context),
  };
}

const notesOf = (notes = []) => notes.map(({ part, text }) => (part ? `${part}: ${text}` : text)).join('; ');

/** The lines that were left out, or nothing when none was. */
function leftOut(broken) {
  const files = Object.entries(broken).map(([name, count]) => `${count} ${count === 1 ? 'line' : 'lines'} of \`${name}\``);
  return files.length === 0 ? [] : ['', `Left out, because they were cut short: ${files.join(', ')}.`];
}

/** The whole file as text. The same lines and notes always give the same text. `broken` is what `brokenIn` gives. */
export function render(lines, { notes = {}, countedVariant = 'default', broken = {} } = {}) {
  const ordered = withoutSteps(inOrder(lines));
  const counting = ordered.filter((line) => counts(line, { countedVariant }) && isAnswer(line));
  const rows = ROWS.map((row) => ({ ...row, ...rowOf(row, ordered, countedVariant) }));
  const table = rows.map((row) => {
    const cells = [row.id, row.question, row.answer, row.evidence, row.otherWay, notesOf(notes[row.id])];
    return `| ${cells.map(cell).join(' | ')} |`;
  });
  return `${[
    '# Measurements',
    '',
    'The answers of the device test (Phase 1), one row for each question S1 to S17. This file is written by `node spike/harness/render.mjs` from the lines in `spike/results/`. It is never edited by hand, and `--check` fails when it was.',
    ...leftOut(broken),
    '',
    '## Method',
    '',
    "- A row is answered only by a line taken on the owner's iPhone in the shape the product will ship: installed with `devicectl`, started from its Home Screen icon, with the cable out and no debugger.",
    `- The build that counts is the \`${countedVariant}\` one.`,
    '- A device line taken in any other way stands under "Taken another way" with how it was taken, and answers nothing.',
    '- A simulator line is not evidence and answers nothing. Simulator lines are not kept in this repository.',
    '- What was read on the Mac or seen by the owner is named as such, and answers no row by itself.',
    `- A row or a part that no line answers reads "${NOT_CHECKED}". A call that failed or was refused is no answer.`,
    '- Notes are written by hand in `spike/results/notes.json` and stand in their own column.',
    '',
    '## Answers',
    '',
    '| Number | Question | Answer | Evidence | Taken another way | Notes |',
    '|---|---|---|---|---|---|',
    ...table,
    '',
    '## Choices Phase 3 builds on',
    '',
    ...CHOICES.map(([choice, row, rule]) => `- ${choice} (${row}): ${rule(counting)}`),
    '',
    '## Details',
    ...rows.flatMap((row) => ['', `### ${row.id} (${row.requirement})`, '', ...(row.details.length > 0 ? row.details : [`- ${NOT_CHECKED}`])]),
    ...(notes.meta ? ['', '## Notes about no row', '', cell(notesOf(notes.meta))] : []),
  ].join('\n')}\n`;
}

const readJson = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {});

/** What the renderer gives for the files in one results folder. */
function renderFolder(folder) {
  const faults = faultsIn(folder);
  if (faults.length > 0) throw new Error(`these lines may not be shown:\n${faults.join('\n')}`);
  const { counted_variant: countedVariant = 'default' } = readJson(join(folder, 'owner-choices.json'));
  if (countedVariant !== 'default' && countedVariant !== 'embedded') throw new Error('counted_variant must be default or embedded');
  const notes = readJson(join(folder, 'notes.json'));
  const lost = Object.keys(notes).filter((id) => id !== 'meta' && !ROWS.some((row) => row.id === id));
  if (lost.length > 0) throw new Error(`notes.json has notes for rows that do not exist: ${lost.join(', ')}`);
  return render(readResults(folder, { skipBroken: true }), { notes, countedVariant, broken: brokenIn(folder) });
}

function main() {
  const { values } = parseArgs({
    options: {
      check: { type: 'boolean', default: false },
      results: { type: 'string', default: join(spike, 'results') },
      out: { type: 'string', default: join(spike, 'MEASUREMENTS.md') },
    },
  });
  const text = renderFolder(values.results);
  if (!values.check) {
    writeFileSync(values.out, text);
    return;
  }
  if (!existsSync(values.out) || readFileSync(values.out, 'utf8') !== text) {
    throw new Error(`${values.out} is not what the renderer gives. Run: node spike/harness/render.mjs`);
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
