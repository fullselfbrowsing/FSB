// The harness's command line, and the engine that runs a script against the runner (SKELETON.md, "The script engine").
//   node spike/harness/run.mjs prepare --host <address of this Mac> [--port 18443] [--pages-port 18080] [--out <folder>]
//     [--state <folder>]
//   node spike/harness/run.mjs serve --script <file> --results <file> --sitting <name> [--install-method <name>]
//     [--build-variant default] [--bind 127.0.0.1] [--port 18443] [--pages-port <that of prepare>] [--state <folder>]
//   node spike/harness/run.mjs stop
//   node spike/harness/run.mjs collect --journal <the runner's own file> --results <file>
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { execFile, spawnSync } from 'node:child_process';
import { createPrivateKey, randomBytes, X509Certificate } from 'node:crypto';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { pinOf, selfSigned } from './cert.mjs';
import { startPages } from './pages.mjs';
import {
  LABELS, ROW_IDS, STATUSES, appendResult, buildLine, buildMacLine, isDeviceFile, readResults, validateLine,
} from './results.mjs';
import { APPLE_APPS, COMMANDS } from './rows.mjs';
import { TELLS } from './tells.mjs';
import { checkAddress, startServer } from './wss.mjs';

const ios = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CONTEXT = join(ios, '..', '.context');
const IDENTITY = join(CONTEXT, 'ios', 'spike', 'identity');
/** The one file that `prepare` writes for the runner. The project builds it when it is there and does without it. */
export const GENERATED_FILE = join(ios, 'spike', 'Runner', 'Generated', 'SpikeBuildConfig.generated.swift');
/** Where `serve` leaves its process id. The rehearsal has a file of its own, so that `stop` never means it. */
export const pidFileOf = (sitting) => join(CONTEXT, ...(sitting === 'rehearsal' ? ['tmp', 'ios'] : ['ios', 'spike']), 'harness.pid');
const DAY_MS = 86_400_000;
/** Where the pages of S5 stand when nobody names another port. */
const PAGES_PORT = 18080;

/** A mistake in the call. It exits 2, any other fault 1. */
export class UsageError extends Error {
  name = 'UsageError';
}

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

/** The socket and the pages stand on one address, each on a port of its own. */
function checkAddresses(host, port, pagesPort) {
  checkAddress(host, port);
  checkAddress(host, pagesPort);
  if (port !== 0 && port === pagesPort) throw new Error('the pages need a port of their own');
}

/** The runner needs real ports: "any free one" is for the server only. */
function checkRunnerAddress(host, port, pagesPort) {
  checkAddresses(host, port, pagesPort);
  if (port === 0 || pagesPort === 0) throw new Error('port must be the one the harness will listen on');
}

const swiftSource = ({ host, port, pagesPort, pin, token }) => `// Written by \`node spike/harness/run.mjs prepare\`. Not in git: it holds the token (D-48).
import Foundation

@objc(SpikeBuildConfig)
final class SpikeBuildConfig: NSObject {
    @objc static func values() -> NSDictionary {
        [
            "host": "${host}",
            "port": ${port},
            "pages_port": ${pagesPort},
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
export function prepare({ host, port, pagesPort = PAGES_PORT, out = dirname(GENERATED_FILE), state = IDENTITY }) {
  checkRunnerAddress(host, port, pagesPort);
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
  writePrivate(join(state, 'prepare.json'), `${JSON.stringify({ host, port, pages_port: pagesPort })}\n`);
  writePrivate(join(out, basename(GENERATED_FILE)), swiftSource({ host, port, pagesPort, pin, token }));
  return { pin, replaced };
}

/**
 * How long a `cmd` step has when it names no other time, how long a runner is gone until it is lost, and how much longer
 * the next command waits for it.
 */
export const DEFAULTS = { commandTimeoutS: 60, lostAfterS: 60, returnAfterS: 300 };
/** After one of these the runner may be gone for good, so nobody waits for its return. */
const MAY_END_THE_RUNNER = ['session_cycle', 'invalidation_watch'];
/** Longer than any script, and still a time that `setTimeout` takes. */
const LONGEST_TIMER_MS = 2 ** 31 - 1;

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isWord = (value) => typeof value === 'string' && value !== '';
const isPositive = (value) => Number.isFinite(value) && value > 0;
const isFlag = (value) => typeof value === 'boolean';

/** What each key of a step may hold. */
const KEYS = {
  label: isWord,
  cmd: (value) => Object.hasOwn(COMMANDS, value),
  args: isObject,
  row: (value) => ROW_IDS.includes(value),
  part: isWord,
  expect: (value) => Array.isArray(value) && value.every((status) => STATUSES.includes(status)),
  timeout_s: isPositive,
  wait: (value) => value === 'hello',
  launched_by: (value) => LABELS.launched_by.includes(value),
  install_method: (value) => LABELS.install_method.includes(value),
  cable: (value) => LABELS.cable.includes(value),
  build_variant: (value) => LABELS.build_variant.includes(value),
  on_timeout: (value) => value === 'record',
  else_goto: isWord,
  max_rounds: (value) => Number.isInteger(value) && value > 0,
  allow_running: isFlag,
  tell: (value) => Object.hasOwn(TELLS, value),
  goto: isWord,
};

/**
 * The kinds of step, read in this order: a step is of the first kind whose key it carries. `run` gives the label to go
 * to, or nothing to go on with the next step.
 */
const STEP_KINDS = [
  { key: 'cmd', needs: [], may: ['args', 'row', 'part', 'timeout_s', 'expect'], run: (sitting, step) => sitting.command(step) },
  {
    key: 'wait',
    needs: ['launched_by', 'cable', 'timeout_s'],
    may: ['install_method', 'build_variant', 'on_timeout', 'else_goto', 'max_rounds', 'allow_running'],
    run: (sitting, step) => sitting.wait(step),
  },
  { key: 'tell', needs: [], may: [], run: (sitting, step) => sitting.tell(step) },
  { key: 'goto', needs: [], may: [], run: (_sitting, step) => step.goto },
];
/** Any step may carry these. */
const COMMON_KEYS = ['label'];

const kindOf = (step) => STEP_KINDS.find(({ key }) => Object.hasOwn(step, key));

/** Throws at the first fault of a script, so that none is met with the phone in hand. */
function checkScript(script, { installMethod }) {
  const fail = (index, text) => {
    throw new UsageError(`step ${index + 1} of the script ${text}`);
  };
  if (!Array.isArray(script) || script.length === 0) throw new UsageError('the script must be a list of steps');
  const labels = new Set();
  script.forEach((step, index) => {
    const kind = isObject(step) ? kindOf(step) : undefined;
    if (!kind) fail(index, 'is of no known kind');
    const allowed = [kind.key, ...kind.needs, ...kind.may, ...COMMON_KEYS];
    for (const key of Object.keys(step)) {
      if (!allowed.includes(key)) fail(index, `has the unknown key ${key}`);
      if (!KEYS[key](step[key])) fail(index, `has a ${key} that is not allowed`);
    }
    for (const key of kind.needs) if (!Object.hasOwn(step, key)) fail(index, `has no ${key}`);
    if (kind.key === 'wait' && !step.install_method && !installMethod) fail(index, 'has no install_method, and there is no --install-method');
    if (labels.has(step.label)) fail(index, `has the label ${step.label}, which is there already`);
    if (step.label) labels.add(step.label);
  });
  script.forEach((step, index) => {
    for (const label of [step.goto, step.else_goto]) if (label && !labels.has(label)) fail(index, `goes to ${label}, which is no label`);
  });
  script.forEach((step, index) => {
    if (step.goto && isEndless(script, index)) fail(index, 'goes round for ever, because no wait is on the way');
  });
}

/** Whether a `goto` comes back to itself with no `wait` between. Every other way back ends after its `max_rounds`. */
function isEndless(script, start) {
  const passed = new Set();
  for (let index = start; index < script.length && kindOf(script[index]).key !== 'wait';) {
    if (passed.has(index)) return true;
    passed.add(index);
    const { goto: label } = script[index];
    index = label ? script.findIndex((step) => step.label === label) : index + 1;
  }
  return false;
}

/** Ends a script before its last step: in the rehearsal at the first fault, and in any sitting when somebody stops it. */
class Ended extends Error {}

/** The whole lines of a file or a folder that keep the rules. Any other is none that a sitting can go by. */
const soundLines = (path) => readResults(path, { skipBroken: true }).filter((line) => validateLine(line).length === 0);

/** What stands in the place of a line that breaks the rules. */
const REJECTED = { status: 'error', detail: 'line_rejected' };
const bareOf = (line) => ({ ...line, ...REJECTED, value: {} });

/** What a step sends. Every `set_apps` brings the ids of Apple's apps, so that no script holds one (T-01-14). */
function argsOf({ cmd, args = {} }) {
  return cmd === 'set_apps' ? { ...args, apps: { ...APPLE_APPS, ...args.apps } } : args;
}

/** Xcode's start is told by the runner itself. Every other start is a bare one. */
const startMethodOf = (launchedBy) => (launchedBy === 'xcodebuild-test' ? 'xcodebuild' : 'bare');

/**
 * One run of a script: which start belongs to which `wait`, what is sent to whom, and what is written.
 *
 * A runner is known by its `run`. `runners` holds every one whose start is in the results file, with the labels of that
 * start. A start that came while no `wait` was open stands in `early` until the next step that needs a runner.
 */
class Sitting {
  constructor({ script, results, deviceRoot, isRehearsal, flags, lostAfterMs, returnAfterMs, say, print, signal }) {
    Object.assign(this, { script, results, deviceRoot, isRehearsal, flags, lostAfterMs, returnAfterMs, say, print, signal });
    this.server = null;
    this.pages = null;
    this.openedAt = null;
    /** The lines of the results file, and those that the disk has not taken yet. */
    this.lines = soundLines(results);
    this.unwritten = [];
    /** Whether some step has no answer, or some line could not be written. */
    this.hasGap = false;

    this.runners = new Map();
    for (const { cmd, run, evidence } of this.lines) {
      if (cmd === 'hello' && run !== null && !this.runners.has(run)) this.know(run, evidence, evidence);
    }
    /** What each command was sent for, by run and id. */
    this.homes = new Map();
    /** The arguments of the last `set_apps` step. */
    this.apps = null;
    /** The lines that are here already, by run and rseq. */
    this.seen = new Set();
    // One runner can meet several harnesses, so no id is ever given twice. The clock is above every id of an earlier
    // harness, also above one that is in no file because that harness was killed. The files help when it was set back.
    this.lastId = Date.now();
    // It says hello in two files of the folder then, and may send a line of the first one again.
    for (const { cmd, run, id, rseq, row, part } of [...this.lines, ...soundLines(dirname(results))]) {
      if (id !== null) this.lastId = Math.max(this.lastId, id);
      if (id !== null && !this.homes.has(`${run} ${id}`)) this.homes.set(`${run} ${id}`, { cmd, row, part });
      if (rseq !== null) this.seen.add(`${run} ${rseq}`);
    }

    /** The run that is connected now. */
    this.connected = null;
    /** The runner that the commands go to. */
    this.runner = null;
    this.waits = [];
    this.openWait = null;
    this.early = null;
    this.step = null;
    this.rounds = new Map();
    this.labels = null;
    this.wake = () => {};
    signal.addEventListener('abort', () => this.wake());
  }

  // What the script asks for.

  async run() {
    if (!this.isRehearsal) await this.speak(TELLS.sound_check);
    const places = new Map(this.script.map((step, index) => [step.label, index]));
    for (let next = 0; next < this.script.length;) {
      await new Promise(setImmediate); // Steps that wait for nothing would keep the signal of `stop` out.
      this.checkStopped();
      const step = this.script[next];
      const label = await kindOf(step).run(this, step);
      next = label === undefined ? next + 1 : places.get(label);
    }
    this.placeEarly();
  }

  checkStopped() {
    if (this.signal.aborted) throw new Ended('stopped');
  }

  /** Waits until `isDone` holds or the time that `deadline` gives has come. Gives whether it held. A stop ends it. */
  async until(isDone, deadline) {
    for (;;) {
      if (isDone()) return true;
      this.checkStopped();
      const left = deadline() - Date.now();
      if (left <= 0) return false;
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, Math.min(left, LONGEST_TIMER_MS));
        this.wake = () => {
          clearTimeout(timer);
          resolve();
        };
      });
    }
  }

  async tell({ tell: key }) {
    this.print(TELLS[key]);
    await this.speak(TELLS[key]);
  }

  /** A Mac without sound must not end a sitting: the sentence is printed as well. */
  async speak(sentence) {
    try {
      await this.say(sentence, { signal: this.signal });
    } catch (error) {
      if (!this.signal.aborted) this.print(`the Mac did not speak: ${error.message}`);
    }
  }

  async wait(step) {
    const opened = Date.now();
    const labels = {
      launched_by: step.launched_by,
      install_method: step.install_method ?? this.flags.install_method,
      cable: step.cable,
      build_variant: step.build_variant ?? this.flags.build_variant,
      sitting: this.flags.sitting,
    };
    const wait = { labels, notBefore: this.waits.at(-1)?.ended ?? this.openedAt, allowsRunning: step.allow_running === true, ended: null, isMet: false };
    this.openWait = wait;
    const running = this.runners.get(this.connected);
    if (this.early) this.judge(this.takeEarly());
    else if (running && !running.hasStopped) this.judgeRunning(running);
    await this.until(() => wait.isMet, () => opened + step.timeout_s * 1000);
    if (wait.isMet) return undefined;

    this.close(wait, null);
    const missed = `wait ${step.launched_by}: no hello in ${step.timeout_s} s`;
    if (this.isRehearsal) throw new Ended(missed);
    this.print(missed);
    if (step.on_timeout === 'record') {
      this.writeMac({ cmd: 'hello', row: 'S1', part: 'start', detail: 'no_hello' }, labels);
    }
    const rounds = this.rounds.get(step) ?? 0;
    if (!step.else_goto || rounds >= (step.max_rounds ?? 1)) return undefined;
    this.rounds.set(step, rounds + 1);
    return step.else_goto;
  }

  async command(step) {
    this.lastId += 1;
    const home = { cmd: step.cmd, row: step.row ?? COMMANDS[step.cmd].row, part: step.part ?? COMMANDS[step.cmd].part, visits: this.pages.visits };
    const current = { id: this.lastId, home, args: argsOf(step), runner: null, sentAt: null, heardAt: null, answer: null };
    if (step.cmd === 'set_apps') this.apps = current.args;
    this.step = current;
    try {
      this.settle();
      const isSent = await this.handOver(current);
      if (isSent) {
        const timeoutMs = (step.timeout_s ?? DEFAULTS.commandTimeoutS) * 1000;
        // A long run goes on without its socket, and ends with its process. Only then another runner can have started.
        const lostAt = () => (step.cmd !== 'long_run' ? this.lostAt(current.runner) : this.isReplaced(current) ? 0 : Infinity);
        // A stop ends the step like a silence: its line tells the next harness where a late answer belongs.
        const isOver = () => current.answer !== null || this.signal.aborted;
        await this.until(isOver, () => Math.min((current.heardAt ?? current.sentAt) + timeoutMs, lostAt()));
      }
      if (current.answer === null) this.unanswered(current, isSent);
      else this.answered(current, step.expect ?? []);
    } finally {
      this.step = null;
    }
  }

  /** Sends the step to the runner, once it is there. False when there is none for it. */
  async handOver(current) {
    const began = Date.now();
    for (;;) {
      // The next step waits longer for a runner that was lost, except where nobody expects it back.
      const patience = () => {
        const isAwaited = this.runner && !this.runner.hasStopped && !this.runner.isGivenUp;
        if (!isAwaited) return 0;
        const lostAt = this.lostAt(this.runner);
        return this.isRehearsal || this.runner.mayHaveEnded ? lostAt : Math.max(began, lostAt) + this.returnAfterMs;
      };
      if (!await this.until(() => this.isUp(this.runner), patience)) {
        if (this.runner) this.runner.isGivenUp = true;
        return false;
      }
      const { runner } = this;
      const { id, home } = current;
      if (!this.sendStep(current)) {
        this.onClose({ run: runner.run }); // It is closing and has not told yet.
        continue;
      }
      this.homes.set(`${runner.run} ${id}`, home);
      current.runner = runner;
      if (MAY_END_THE_RUNNER.includes(home.cmd)) runner.mayHaveEnded = true;
      return true;
    }
  }

  sendStep(current) {
    const { id, home, args } = current;
    if (home.cmd === 'set_apps') this.runner.apps = { id, args, isAnswered: false };
    else this.sendApps(this.runner);
    current.sentAt = Date.now();
    return this.server.send({ id, cmd: home.cmd, args });
  }

  /**
   * The apps of `set_apps` are in the runner's process and end with it. One that took over in the middle of a script gets
   * them before its first step, and once more under the same id when a dropped connection may have lost them.
   */
  sendApps(runner) {
    if (this.apps === null) return;
    if (runner.apps?.args !== this.apps) {
      this.lastId += 1;
      runner.apps = { id: this.lastId, args: this.apps, isAnswered: false };
      this.homes.set(`${runner.run} ${this.lastId}`, { cmd: 'set_apps', row: 'meta', part: null });
    }
    if (!runner.apps.isAnswered) this.server.send({ id: runner.apps.id, cmd: 'set_apps', args: runner.apps.args });
  }

  answered({ home, answer }, expected) {
    const text = `${home.cmd}: ${[answer.status, answer.detail].filter(Boolean).join(' ')}`;
    const isFault = (answer.status === 'refused' || answer.status === 'error') && !expected.includes(answer.status);
    if (this.isRehearsal && isFault) throw new Ended(text);
    this.print(text);
  }

  /** Whether another runner has taken the place of the one that has this step. */
  isReplaced({ runner }) {
    return this.runner !== runner;
  }

  unanswered(current, isSent) {
    const { id, home, runner } = current;
    const detail = isSent ? 'no_answer' : 'not_sent';
    this.writeMac({ id, run: runner?.run ?? null, ...home, detail }, runner?.labels ?? this.labels);
    this.hasGap = true;
    const why = isSent ? `no answer${this.isReplaced(current) ? ', because another runner has taken its place' : ''}` : 'not sent, because no runner is there';
    const text = `${home.cmd}: ${why}`;
    if (this.isRehearsal) throw new Ended(text);
    this.print(text);
  }

  // Which runner is there.

  /** Remembers a runner by its start. `evidence` is its own, and `labels` those of its `wait`. */
  know(run, evidence, labels) {
    const own = Object.fromEntries(Object.keys(LABELS).map((field) => [field, labels[field]]));
    const runner = { run, evidence, labels: own, goneSince: 0, hasStopped: false, isGivenUp: false, mayHaveEnded: false, apps: null };
    this.runners.set(run, runner);
    return runner;
  }

  isUp(runner) {
    return runner !== null && runner.run === this.connected && !runner.hasStopped && !runner.isGivenUp;
  }

  /** When a runner that is gone counts as lost. The time runs from the drop, and one that fell silent is dropped after 90 seconds. */
  lostAt(runner) {
    return runner.goneSince === null ? Infinity : runner.goneSince + this.lostAfterMs;
  }

  onHello(hello) {
    const { run, evidence } = hello;
    this.connected = run;
    this.print(`hello from ${run}`);
    const known = this.runners.get(run);
    if (known) {
      known.goneSince = null;
      this.reconnected(known, hello);
    } else if (this.early?.run === run) {
      this.early.said.push(hello);
    } else {
      this.placeEarly(); // A newer process: the one before it is no more.
      const start = { run, method: evidence?.start_method, began: Date.now() - evidence?.process_age_s * 1000, said: [hello] };
      if (this.openWait) this.judge(start);
      else if (this.step) this.place(start);
      else this.early = start;
    }
    this.wake();
  }

  onClose({ run, how }) {
    if (this.connected === run) this.connected = null;
    const runner = this.runners.get(run);
    if (runner) runner.goneSince ??= Date.now();
    // Over a night nobody is there to see it, and a runner that is gone for good cannot say how it went.
    if (how && this.step?.home.cmd === 'long_run' && this.step.runner?.run === run) {
      const { id, home: { row, part } } = this.step;
      this.writeMac({ cmd: 'mac:connection', status: 'value', id, run, row, part, detail: how }, runner.labels);
    }
    this.wake();
  }

  reconnected(runner, hello) {
    this.writeHello(hello, runner.labels, { row: 'meta', part: 'reconnect' });
    if (this.openWait) this.judgeRunning(runner);
    else if (this.step) {
      this.settle();
      // A step with no line yet may have gone into a connection that was dead already. Its time starts again, and a runner
      // does nothing twice for one id.
      if (runner === this.runner && runner === this.step.runner && this.step.heardAt === null) this.sendStep(this.step);
    }
  }

  /** Before a command: a start that came between the steps gets its place, and an earlier runner that lives on is ended. */
  settle() {
    const running = this.runners.get(this.connected);
    if (this.early) this.placeEarly();
    else if (running && running !== this.runner && !running.hasStopped) this.sendStop(running.run);
  }

  /** A runner that was there before the open `wait`. */
  judgeRunning(runner) {
    const { labels, allowsRunning } = this.openWait;
    if (allowsRunning && runner.evidence.start_method === startMethodOf(labels.launched_by)) this.close(this.openWait, runner);
    else if (!allowsRunning) this.sendStop(runner.run); // This `wait` asks for a new process.
  }

  /** A start while a `wait` is open: it ends the `wait`, or it belongs to an earlier one and is over. */
  judge(start) {
    const { labels, notBefore, allowsRunning } = this.openWait;
    if (start.method === startMethodOf(labels.launched_by) && (allowsRunning || start.began >= notBefore)) {
      this.close(this.openWait, this.enter(start, labels));
    } else {
      this.turnAway(start, this.waitOf(start));
    }
  }

  /** A start while no `wait` is open: it takes the place of the lost runner, unless its `wait` had timed out. */
  place(start) {
    const wait = this.waitOf(start);
    if (wait?.isMet) this.runner = this.enter(start, wait.labels);
    else this.turnAway(start, wait);
  }

  takeEarly() {
    const start = this.early;
    this.early = null;
    return start;
  }

  placeEarly() {
    if (this.early) this.place(this.takeEarly());
  }

  /** The last `wait` that a start fits and that had not ended when its process began. */
  waitOf({ method, began }) {
    return this.waits.findLast(({ labels, notBefore, allowsRunning }) => method === startMethodOf(labels.launched_by) && (allowsRunning || began >= notBefore));
  }

  turnAway(start, wait) {
    if (wait) this.enter(start, wait.labels);
    else this.print(`the runner ${start.run} was started for no wait of this script: it is stopped and not written`);
    this.sendStop(start.run);
  }

  /** Writes a start, and what the same process said since. */
  enter({ run, said }, labels) {
    const [first, ...since] = said;
    const runner = this.know(run, first.evidence, labels);
    runner.goneSince = run === this.connected ? null : Date.now();
    this.writeHello(first, labels, { row: 'S1', part: 'start' });
    for (const message of since) {
      if (message.cmd === 'hello') this.writeHello(message, labels, { row: 'meta', part: 'reconnect' });
      else this.take(message, runner);
    }
    return runner;
  }

  /** Ends the open `wait`, with the runner that met it or with none. */
  close(wait, runner) {
    Object.assign(wait, { ended: Date.now(), isMet: runner !== null });
    this.waits.push(wait);
    this.openWait = null;
    this.runner = runner;
    this.labels = runner?.labels ?? wait.labels;
    if (runner) Object.assign(runner, { isGivenUp: false, mayHaveEnded: false });
  }

  sendStop(run) {
    if (this.connected !== run) return;
    this.lastId += 1;
    this.homes.set(`${run} ${this.lastId}`, { cmd: 'stop', row: 'meta', part: null });
    this.server.send({ id: this.lastId, cmd: 'stop', args: {} });
  }

  // What is written.

  onMessage(message) {
    const runner = this.runners.get(this.connected);
    if (message.cmd === 'hello' || message.run !== this.connected) this.print(`${this.connected} sent what is no answer`);
    else if (runner) this.take(message, runner);
    else if (this.early?.run === this.connected) this.early.said.push(message);
    // The start of any other runner is not written, so its answer to `stop` is not either.
  }

  /** Writes a line of a runner whose start is written, and ends the step in hand when it is its answer. */
  take(message, runner) {
    if (this.isRepeated(message)) return;
    const home = this.homes.get(`${runner.run} ${message.id}`);
    const written = this.write(this.isPageLost(message, home) ? { ...message, status: 'error', detail: 'page_not_fetched' } : message, runner, home);
    if (message.cmd === 'stop' && written.status === 'value') runner.hasStopped = true;
    if (runner.apps && message.id === runner.apps.id) runner.apps.isAnswered = true;
    if (this.step?.id === message.id && this.step.runner === runner) {
      this.step.heardAt = Date.now();
      if (message.cmd === this.step.home.cmd) this.step.answer = written;
      this.wake();
    }
  }

  /**
   * Whether Safari never asked for the page that the runner did not find in its tree. The runner cannot tell this from a
   * page whose content is missing there, which is an answer to S5.
   */
  isPageLost({ cmd, status, detail, value }, home) {
    return cmd === 'web_content' && status === 'value' && detail === 'no_heading' && value?.target === 'safari' && home?.visits === this.pages.visits;
  }

  /** Whether a line is here already. After a drop the runner sends again what may not have arrived. */
  isRepeated({ run, rseq }) {
    const isRepeated = this.seen.has(`${run} ${rseq}`);
    this.seen.add(`${run} ${rseq}`);
    return isRepeated;
  }

  writeHello(hello, labels, { row, part }) {
    if (this.isRepeated(hello)) return;
    const { status } = this.write(hello, { run: hello.run, evidence: hello.evidence, labels }, { cmd: 'hello', row, part });
    if (status !== 'value') this.hasGap = true;
  }

  /**
   * Writes the line for a message. One that breaks the rules is replaced by a line that says so, and costs no more than
   * itself. Gives the status and detail that stand in the file.
   */
  write(message, { evidence, labels }, home) {
    const line = buildLine(message, { labels, row: home?.row, part: home?.part });
    const reasons = validateLine(line);
    if (reasons.length === 0) {
      this.append(line);
      return line;
    }
    this.print(`${home?.cmd ?? 'an answer'}: not written as it came: ${reasons.join('; ')}`);
    const bare = bareOf(line);
    const known = { ...bare, evidence: { ...evidence, ...labels } };
    const sound = home?.cmd === 'hello' ? undefined : [bare, known].find((candidate) => validateLine(candidate).length === 0);
    if (sound) this.append(sound);
    else if (home) this.writeMac({ id: message.id, run: message.run, ...home, ...REJECTED }, labels);
    return REJECTED;
  }

  /** A line with no runner behind it. It never counts. */
  writeMac(entry, labels) {
    const lines = [...this.lines, ...this.unwritten];
    this.append(buildMacLine({ status: 'error', source: 'mac', ...entry }, { lines, labels, flags: this.flags }));
  }

  /** A line that the disk does not take is kept and tried again before the next one: a sitting is not repeated. */
  append(line) {
    this.unwritten.push(line);
    this.flush();
  }

  flush() {
    while (this.unwritten.length > 0) {
      try {
        this.lines.push(appendResult(this.results, this.unwritten[0], { deviceRoot: this.deviceRoot }));
      } catch (error) {
        this.print(`a line could not be written: ${error.message}`);
        if (error.code) return; // The disk may take it later.
        this.hasGap = true;
      }
      this.unwritten.shift();
    }
  }

  /** The last try. What the disk still does not take is printed, so that it is not lost with this process. */
  finish() {
    this.flush();
    if (this.unwritten.length === 0) return;
    this.hasGap = true;
    this.print(`${this.unwritten.length} lines were never written:`);
    for (const line of this.unwritten) this.print(JSON.stringify(line));
  }
}

const say = (sentence, { signal }) => new Promise((resolve, reject) => {
  execFile('/usr/bin/say', [sentence], { timeout: 20_000, signal }, (error) => (error ? reject(error) : resolve()));
});

/** The folder that `prepare` filled. `pagesPort` is where the runner looks for the pages. */
function readIdentity(state) {
  const [key, cert, token, prepared] = ['key.pem', 'cert.pem', 'token', 'prepare.json'].map((name) => readText(join(state, name)));
  if (!key || !cert || !token || !prepared) throw new UsageError(`${state} holds no identity: run prepare first`);
  return { key, cert, token: token.trim(), pagesPort: JSON.parse(prepared).pages_port };
}

function readScript(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    throw new UsageError(`the script cannot be read: ${error.message}`);
  }
}

/**
 * Runs one script against the runner that dials in, and gives the exit code: 0 when every step was answered, else 1.
 * A mistake in the call is a `UsageError`, before the port is open.
 *
 * Six options have no flag and are for the tests: `say`, `print`, `lostAfterS` (a runner that is gone this long is
 * lost), `returnAfterS` (how much longer the next command waits for it), `pidFile` and `deviceRoot` of `appendResult`.
 */
export async function serve({
  script: file,
  results,
  sitting: name,
  installMethod,
  buildVariant = 'default',
  bind = '127.0.0.1',
  port = 18443,
  pagesPort: wantedPagesPort,
  state = IDENTITY,
  say: speak = say,
  print = (text) => process.stdout.write(`${text}\n`),
  lostAfterS = DEFAULTS.lostAfterS,
  returnAfterS = DEFAULTS.returnAfterS,
  pidFile,
  deviceRoot,
}) {
  if (!file || !results) throw new UsageError('serve needs --script, --results and --sitting');
  const flags = { sitting: name, install_method: installMethod, build_variant: buildVariant };
  for (const [field, word] of Object.entries(flags)) {
    const mayBeMissing = field === 'install_method' && word === undefined;
    if (!mayBeMissing && !LABELS[field].includes(word)) throw new UsageError(`--${field.replace('_', '-')} must be one of ${LABELS[field].join(', ')}`);
  }
  const isRehearsal = name === 'rehearsal';
  const isDevice = isDeviceFile(results, { deviceRoot });
  if (isRehearsal && isDevice) throw new UsageError('the results of a rehearsal may not lie among the device results');
  if (!isRehearsal && !isDevice) throw new UsageError('the results of a sitting must lie in spike/results/');
  const { pagesPort: preparedPagesPort, ...identity } = readIdentity(state);
  const pagesPort = wantedPagesPort ?? preparedPagesPort;
  orUsageError(() => checkAddresses(bind, port, pagesPort));
  const script = readScript(file);
  checkScript(script, { installMethod });

  const stopping = new AbortController();
  const sitting = new Sitting({
    script, results, deviceRoot, isRehearsal, flags, say: speak, print, lostAfterMs: lostAfterS * 1000, returnAfterMs: returnAfterS * 1000, signal: stopping.signal,
  });
  // The server ends the process when a handler throws. A fault here costs one message.
  const guarded = (handle) => (event) => {
    try {
      handle(event);
    } catch (error) {
      sitting.hasGap = true;
      print(`a message could not be handled: ${error.message}`);
    }
  };
  const pages = await startPages({ host: bind, port: pagesPort });
  const server = await startServer({
    host: bind,
    port,
    ...identity,
    onHello: guarded((hello) => sitting.onHello(hello)),
    onMessage: guarded((message) => sitting.onMessage(message)),
    onClose: guarded((closed) => sitting.onClose(closed)),
  }).catch(async (error) => {
    await pages.stop();
    throw error;
  });
  Object.assign(sitting, { server, pages });
  sitting.openedAt = Date.now();

  const pids = pidFile ?? pidFileOf(name);
  const removePid = () => {
    if (readText(pids).trim() === String(process.pid)) rmSync(pids, { force: true });
  };
  const interrupt = () => stopping.abort();
  process.on('exit', removePid);
  process.once('SIGINT', interrupt);
  process.once('SIGTERM', interrupt);
  try {
    writePrivate(pids, `${process.pid}\n`);
    print(`pages on http://${bind.includes(':') ? `[${bind}]` : bind}:${pages.port}/a`);
    print(`listening on ${bind}:${server.port}`);
    await sitting.run();
    sitting.finish();
    return sitting.hasGap ? 1 : 0;
  } catch (error) {
    sitting.finish();
    if (!(error instanceof Ended)) throw error;
    print(error.message);
    return 1;
  } finally {
    process.off('SIGINT', interrupt);
    process.off('SIGTERM', interrupt);
    process.off('exit', removePid);
    await Promise.all([server.stop(), pages.stop()]);
    removePid();
  }
}

/**
 * Brings the lines of the runner's own file that no file in the folder of `results` holds, and gives the exit code. Only a
 * run whose hello is in `results` is taken, and its start was labelled there. A line goes where the other lines of its
 * command went, and else where its command belongs. What breaks the rules is written as an error, like any answer, so that
 * a second call finds nothing missing.
 */
export function collect({ journal, results, deviceRoot, print = (text) => process.stdout.write(`${text}\n`) }) {
  if (!journal || !results) throw new UsageError('collect needs --journal and --results');
  for (const file of [journal, results]) if (!existsSync(file)) throw new UsageError(`${file} is not there`);
  const starts = new Map();
  for (const { cmd, run, evidence } of soundLines(results)) if (cmd === 'hello' && run !== null && !starts.has(run)) starts.set(run, evidence);
  const homes = new Map();
  const held = new Set();
  for (const { run, rseq, id, row, part } of soundLines(dirname(results))) {
    if (rseq !== null) held.add(`${run} ${rseq}`);
    if (id !== null && !homes.has(`${run} ${id}`)) homes.set(`${run} ${id}`, { row, part });
  }
  const strangers = new Set();
  let brought = 0;
  let lost = 0;
  for (const message of readResults(journal, { skipBroken: true })) {
    if (!isObject(message)) continue;
    const { cmd, run, rseq, id } = message;
    if (held.has(`${run} ${rseq}`)) continue;
    if (!starts.has(run)) {
      strangers.add(run);
      continue;
    }
    held.add(`${run} ${rseq}`);
    // The start is in `results`, so any other hello of the run is that of a reconnect.
    const home = cmd === 'hello' ? { row: 'meta', part: 'reconnect' } : homes.get(`${run} ${id}`);
    const line = buildLine(message, { labels: starts.get(run), ...home, source: 'journal' });
    const reasons = validateLine(line);
    if (reasons.length > 0) print(`${run} ${rseq}: not written as it stands there: ${reasons.join('; ')}`);
    try {
      appendResult(results, reasons.length > 0 ? bareOf(line) : line, { deviceRoot });
      brought += 1;
    } catch (error) {
      if (error.code) throw error; // The disk. A second call brings the rest.
      lost += 1;
      print(`${run} ${rseq}: ${error.message}`);
    }
  }
  print(`${brought} ${brought === 1 ? 'line' : 'lines'} brought into ${basename(results)}`);
  if (strangers.size > 0) print(`${strangers.size} ${strangers.size === 1 ? 'run' : 'runs'} of the runner's own file left out, with no hello in ${basename(results)}`);
  return lost > 0 ? 1 : 0;
}

/** Whether a process is a harness. Nothing else is ever signalled, because a process id is given again after its end. */
function isHarness(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  const { stdout } = spawnSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8' });
  return (stdout ?? '').includes('run.mjs serve');
}

/** Ends the harness that `pidFile` names, and gives the exit code: 1 only when it is still there after five seconds. */
export async function stop({ pidFile = pidFileOf('first') } = {}) {
  const pid = Number(readText(pidFile).trim() || NaN);
  if (isHarness(pid)) {
    process.kill(pid, 'SIGTERM');
    const deadline = Date.now() + 5000;
    while (isHarness(pid) && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 100));
    if (isHarness(pid)) return 1;
  }
  rmSync(pidFile, { force: true });
  return 0;
}

const text = { type: 'string' };

/** The verbs of the command line: the flags of each, and what it does with them. Each may give an exit code. */
const VERBS = {
  prepare: {
    options: { host: text, port: text, 'pages-port': text, out: text, state: text },
    run({ host, port = '18443', 'pages-port': pages = `${PAGES_PORT}`, ...folders }) {
      orUsageError(() => checkRunnerAddress(host, Number(port), Number(pages)));
      const { pin, replaced } = prepare({ host, port: Number(port), pagesPort: Number(pages), ...folders });
      process.stdout.write(`pin ${pin}\n`);
      if (replaced) process.stderr.write('the earlier certificate or token could not be kept: build and install the runner again\n');
    },
  },
  serve: {
    options: { script: text, results: text, sitting: text, 'install-method': text, 'build-variant': text, bind: text, port: text, 'pages-port': text, state: text },
    run: ({ 'install-method': installMethod, 'build-variant': buildVariant, port = '18443', 'pages-port': pages, ...flags }) => (
      serve({ ...flags, installMethod, buildVariant, port: Number(port), pagesPort: pages && Number(pages) })
    ),
  },
  collect: { options: { journal: text, results: text }, run: collect },
  stop: {
    options: {},
    async run() {
      const code = await stop();
      if (code !== 0) process.stderr.write('the harness is still running\n');
      return code;
    },
  },
};

async function main([name, ...args]) {
  if (!Object.hasOwn(VERBS, name ?? '')) throw new UsageError(`usage: run.mjs <${Object.keys(VERBS).join(' | ')}> [flags]`);
  const verb = VERBS[name];
  const { values } = orUsageError(() => parseArgs({ args, options: verb.options }));
  return verb.run({ ...values });
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((code = 0) => {
    process.exitCode = code;
  }, (error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = error instanceof UsageError ? 2 : 1;
  });
}
