#!/usr/bin/env node
/**
 * Cuts extension/background.js into the parts in extension/background/.
 *
 * Each part is one unbroken stretch of the file, moved word for word, and an
 * import line takes its place. Every statement still runs in the same order and
 * in the same global scope, and putting each part back at its line gives the old
 * file, byte for byte. `--check` proves that.
 *
 * It finds the stretches by the names of their first and last statement, not by
 * line, so it also cuts the single file of a branch that began before the parts.
 * A branch with no edits inside the stretches does not need that: it merges main
 * as usual. One with edits there keeps them by merging main in three steps:
 *
 *   1. Merge the last commit of main with the single file, the parent of the one
 *      that added this script. Cut the result with main's copy of the script
 *      (--root=<the branch's checkout>), and commit.
 *   2. Merge the commit that added keyboard-input.js, the last part. Where a part
 *      conflicts, keep the branch's side: main only moved those lines.
 *   3. Merge the rest of main.
 *
 * Cutting first and merging main at once is worse than not cutting: git finds no
 * common ancestor for the parts, so every later edit on main is a conflict.
 *
 * Usage:
 *   node scripts/split-worker-source.mjs [part ...]        cut these parts, or all that are not cut yet
 *   node scripts/split-worker-source.mjs --check <commit>  compare with background.js at that commit
 *   --root=<dir>                                           work on another checkout
 */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as acorn from 'acorn';

// First and last statement of each part, in file order. A name with globalThis.
// means the statement that sets it.
//
// fsbRestoreLatticeReplayCheckpoints stands right after session-replay and stays
// out of it: restoreServiceWorkerStateOnWake asks for it while the worker loads,
// far above that line, and would skip the recovery of replays without an error.
export const PARTS = [
  { name: 'visual-session-store', from: 'getMcpVisualSessionManager', to: 'restorePersistedMcpVisualSessions' },
  { name: 'delegation', from: 'fsbDelegationBootPromise', to: 'bootstrapDelegationController' },
  { name: 'visual-session-lifecycle', from: 'updateMcpVisualSessionProgress', to: 'globalThis.resolveMcpVisualSessionTabId' },
  { name: 'triggers', from: 'fsbTriggerObserveWatchdogName', to: 'globalThis.fsbTriggerHandleRefreshPollForTest' },
  { name: 'session-replay', from: 'FSB_REPLAY_CHECKPOINT_KIND', to: 'fsbReplayCleanupFailedRecovery' },
  { name: 'cdp-tools', from: 'isCdpDebuggerContention', to: 'handleMonacoEditorInsert' },
  { name: 'keyboard-input', from: 'keyboardEmulator', to: 'keyboardActionLeaseHoldMs' },
];

const WORKER = 'extension/background.js';
const partFile = (name) => `extension/background/${name}.js`;
const importLine = (name) => `importScripts('background/${name}.js'); // in place: its statements keep their turn`;

function namesOf(statement) {
  if (statement.type === 'VariableDeclaration') return statement.declarations.map((d) => d.id.name);
  return statement.id ? [statement.id.name] : [];
}

/** Where a part stands in `source`: { start, end } offsets, or null when its first statement is not there. */
export function findStretch(source, { name, from, to }) {
  const comments = [];
  const { body } = acorn.parse(source, { ecmaVersion: 'latest', sourceType: 'script', locations: true, onComment: comments });
  const matching = (wanted) => body.filter((statement) => (wanted.startsWith('globalThis.')
    ? !/Declaration$/.test(statement.type) && source.slice(statement.start, statement.end).includes(wanted + ' =')
    : namesOf(statement).includes(wanted)));
  const first = matching(from);
  if (first.length === 0) return null;
  const last = matching(to);
  if (first.length !== 1 || last.length !== 1 || last[0].start < first[0].start) {
    throw new Error(`${name}: expected one ${from} and one ${to} after it, found ${first.length} and ${last.length}`);
  }
  // The comment directly above the first statement goes with it.
  let { start } = first[0];
  for (let line = first[0].loc.start.line; ;) {
    const above = comments.find((comment) => comment.loc.end.line === line - 1 && comment.loc.start.column === 0);
    if (!above) break;
    start = above.start;
    line = above.loc.start.line;
  }
  const { end } = last[0];
  if (source[end] !== '\n' || (start > 0 && source[start - 1] !== '\n')) throw new Error(`${name}: the stretch does not begin and end on lines of its own`);
  return { start, end };
}

/**
 * background.js with every part back in its place. `read` gives a file by its path in the repository.
 * Only a comment may follow an import: a line with code after it stays, and the comparison fails.
 */
export function joinWorker(read) {
  return read(WORKER).replace(/^importScripts\('background\/([a-z0-9-]+)\.js'\);[ \t]*(?:\/\/.*)?\n/gm, (_line, name) => read(partFile(name)));
}

export function split(root, wanted = []) {
  const file = join(root, WORKER);
  const before = joinWorker((rel) => readFileSync(join(root, rel), 'utf8'));
  const unknown = wanted.filter((name) => !PARTS.some((part) => part.name === name));
  if (unknown.length) throw new Error(`no such part: ${unknown.join(', ')}`);
  const cut = [];
  for (const part of PARTS) {
    if (wanted.length && !wanted.includes(part.name)) continue;
    const source = readFileSync(file, 'utf8');
    const stretch = findStretch(source, part);
    const target = join(root, partFile(part.name));
    if (!stretch) {
      if (wanted.length || !existsSync(target)) throw new Error(`${part.name}: ${part.from} is not in background.js`);
      continue;
    }
    if (existsSync(target)) throw new Error(`${part.name}: ${partFile(part.name)} exists, but its code is still in background.js`);
    const text = source.slice(stretch.start, stretch.end) + '\n';
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, text);
    writeFileSync(file, source.slice(0, stretch.start) + importLine(part.name) + source.slice(stretch.end));
    cut.push({ name: part.name, lines: text.split('\n').length - 1 });
  }
  if (joinWorker((rel) => readFileSync(join(root, rel), 'utf8')) !== before) throw new Error('the parts put back together are not the old file');
  return cut;
}

/** Throws unless the parts, put back, equal background.js at `commit`, with that commit's own parts put back. */
export function check(root, commit) {
  const now = joinWorker((rel) => readFileSync(join(root, rel), 'utf8'));
  const then = joinWorker((rel) => execFileSync('git', ['show', `${commit}:${rel}`], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 }));
  if (now !== then) {
    const lines = [now, then].map((text) => text.split('\n'));
    const at = lines[0].findIndex((line, index) => line !== lines[1][index]);
    throw new Error(`the worker differs from ${commit} at line ${at + 1} of the joined file:\n  now:  ${lines[0][at]}\n  then: ${lines[1][at]}`);
  }
  return now.split('\n').length - 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const rootArg = args.find((arg) => arg.startsWith('--root='));
  const root = rootArg ? resolve(rootArg.slice(7)) : resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const rest = args.filter((arg) => arg !== rootArg);
  try {
    if (rest[0] === '--check') {
      if (!rest[1]) throw new Error('--check needs a commit');
      const lines = check(root, rest[1]);
      console.log(`The worker's parts, put back in place, are background.js of ${rest[1]}, byte for byte (${lines} lines).`);
    } else {
      const cut = split(root, rest);
      for (const { name, lines } of cut) console.log(`${partFile(name)}: ${lines} lines`);
      console.log(`${WORKER}: ${readFileSync(join(root, WORKER), 'utf8').split('\n').length - 1} lines${cut.length ? '' : ', nothing left to cut'}`);
    }
  } catch (error) {
    console.error(`split-worker-source: ${error.message}`);
    process.exit(1);
  }
}
