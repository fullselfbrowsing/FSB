// A runner without a phone, for every test of the script engine. It speaks the wire contract of SKELETON.md on client.mjs.
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pinOf } from '../harness/cert.mjs';
import { readResults } from '../harness/results.mjs';
import { prepare, serve } from '../harness/run.mjs';
import { CLOSE, TEXT, connect } from './client.mjs';
import { RUNNER_EVIDENCE, SIMULATOR_EVIDENCE } from './lines.mjs';

/** Longer than any test waits. Nothing here is a measurement, because other work loads this Mac. */
const PATIENCE_MS = 60_000;

/** Waits until `look` gives something that is not false, null or undefined. */
export async function until(look, what) {
  const deadline = Date.now() + PATIENCE_MS;
  for (;;) {
    const found = look();
    if (found) return found;
    if (Date.now() > deadline) throw new Error(`waited in vain for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

export const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * One runner process.
 *
 * `answers` maps a command to its answer: an object laid over `{ status: 'value', value: {} }`, `null` for silence, or a
 * function of the command and the runner that gives one of the two, or nothing when it has sent its lines itself. A
 * command that is not in `answers` is answered with a plain value. After its answer to `stop` the process is gone.
 *
 * `startedAt` is when its process began, from which its `process_age_s` follows. `evidence` lies over that of a device or
 * a simulator.
 */
export class StandIn {
  constructor({ port, pin, token, environment = 'device', run = randomBytes(4).toString('hex'), evidence = {}, answers = {}, startedAt = Date.now() }) {
    this.address = { port, pin };
    this.token = token;
    this.run = run;
    this.base = { ...(environment === 'device' ? RUNNER_EVIDENCE : SIMULATOR_EVIDENCE), ...evidence };
    this.answers = answers;
    this.startedAt = startedAt;
    this.rseq = 0;
    /** The commands in the order in which they came. */
    this.received = [];
    /** What went out besides the hellos. */
    this.sent = [];
    /** Whether the process has ended by `stop`. */
    this.stopped = false;
    this.connection = null;
  }

  get evidence() {
    return { ...this.base, process_age_s: Math.max(0, Date.now() - this.startedAt) / 1000 };
  }

  /** Dials and says hello. A second call is a reconnect of the same process. */
  async dial() {
    const connection = await connect({ ...this.address, waitMs: PATIENCE_MS * 10 });
    this.connection = connection;
    connection.sendJson({ cmd: 'hello', token: this.token, run: this.run, rseq: this.nextRseq(), evidence: this.evidence });
    this.reading = this.read(connection);
    return this;
  }

  nextRseq() {
    this.rseq += 1;
    return this.rseq - 1;
  }

  async read(connection) {
    for (;;) {
      const frame = await connection.nextFrame();
      if (frame === null || frame.opcode === CLOSE) break;
      if (frame.opcode !== TEXT) continue;
      const command = JSON.parse(frame.payload.toString('utf8'));
      if (this.received.some(({ id }) => id === command.id)) continue; // The runner does nothing twice.
      this.received.push(command);
      await this.answer(command);
    }
    if (this.connection === connection) this.connection = null;
  }

  async answer(command) {
    const known = Object.hasOwn(this.answers, command.cmd) ? this.answers[command.cmd] : {};
    const reply = typeof known === 'function' ? await known(command, this) : known;
    if (reply) this.send({ id: command.id, cmd: command.cmd, ...reply });
    if (reply && command.cmd === 'stop') {
      this.stopped = true;
      this.drop();
    }
  }

  /** Sends one line. The runner's own fields are filled in. */
  send(line) {
    const whole = { status: 'value', value: {}, duration_ms: 1, run: this.run, rseq: this.nextRseq(), evidence: this.evidence, ...line };
    this.sent.push(whole);
    this.connection?.sendJson(whole);
    return whole;
  }

  /** The socket is lost and the process lives. */
  drop() {
    this.connection?.socket.end();
    this.connection = null;
  }

  /** Waits for the command to come, for the `times`th time. */
  got(cmd, times = 1) {
    return until(() => this.received.filter((command) => command.cmd === cmd)[times - 1], `${cmd} at the runner`);
  }

  names() {
    return this.received.map((command) => command.cmd);
  }
}

/** The certificate and the token are made once for a test file. */
let identity = null;
function madeIdentity() {
  if (identity) return identity;
  const state = mkdtempSync(join(tmpdir(), 'spike-identity-'));
  process.on('exit', () => rmSync(state, { recursive: true, force: true }));
  prepare({ host: '127.0.0.1', port: 18443, state, out: join(state, 'out') });
  identity = { state, pin: pinOf(readFileSync(join(state, 'cert.pem'), 'utf8')), token: readFileSync(join(state, 'token'), 'utf8').trim() };
  return identity;
}

/** A runner that has not dialled yet, for the harness on this port. */
export function standInFor(port, more = {}) {
  const { pin, token } = madeIdentity();
  return new StandIn({ port, pin, token, ...more });
}

/** The options of `serve` for a script given as an array, in a folder of its own. A device sitting unless `sitting` says otherwise. */
export function optionsFor({ folder, script, sitting = 'first', ...more }) {
  const deviceRoot = join(folder, 'results');
  mkdirSync(deviceRoot, { recursive: true });
  const isRehearsal = sitting === 'rehearsal';
  const file = join(folder, 'script.json');
  writeFileSync(file, JSON.stringify(script));
  return {
    script: file,
    results: isRehearsal ? join(folder, 'rehearsal.jsonl') : join(deviceRoot, 'first-a.jsonl'),
    sitting,
    installMethod: isRehearsal ? 'xcodebuild' : 'devicectl-install',
    port: 0,
    pagesPort: 0,
    state: madeIdentity().state,
    pidFile: join(folder, 'harness.pid'),
    deviceRoot,
    say: () => {},
    print: () => {},
    ...more,
  };
}

/**
 * Starts `serve` on a script for the test `t` and gives what the test needs around it. `code` is a promise of the exit
 * code. `onSay` is called with each sentence, so that a stand-in can start when the Mac asks for it.
 */
export async function startSitting(t, { onSay = () => {}, ...given }) {
  const folder = mkdtempSync(join(tmpdir(), 'spike-serve-'));
  const printed = [];
  const said = [];
  const options = optionsFor({
    folder,
    say: async (sentence) => {
      said.push(sentence);
      await onSay(sentence);
    },
    print: (text) => printed.push(text),
    ...given,
  });
  const code = serve(options);
  const runners = [];
  t.after(async () => {
    // A test that failed leaves its harness behind. This is the way out that `stop` takes.
    process.emit('SIGTERM');
    await code.catch(() => {});
    for (const runner of runners) runner.drop();
    rmSync(folder, { recursive: true, force: true });
  });
  const port = () => /^listening on .*:(\d+)$/.exec(printed.find((text) => text.startsWith('listening')) ?? '')?.[1];
  await Promise.race([until(port, 'the open port'), code]);
  const environment = options.sitting === 'rehearsal' ? 'simulator' : 'device';
  return {
    code,
    options,
    printed,
    said,
    lines: () => readResults(options.results, { skipBroken: true }),
    /** A runner of this sitting that has not dialled yet. */
    runner(more = {}) {
      const runner = standInFor(Number(port()), { environment, ...more });
      runners.push(runner);
      return runner;
    },
    /** Lets a runner of an earlier harness dial this one from now on. */
    takes(runner) {
      runner.address = { ...runner.address, port: Number(port()) };
      runners.push(runner);
      return runner;
    },
    /** Waits until the harness has the first hello of this runner. */
    sawHello: ({ run }) => until(() => printed.some((text) => text.includes(run)), `the hello of ${run}`),
  };
}
