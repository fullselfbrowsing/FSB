/**
 * Safari native host: the microphone's frames.
 *
 * Voice input in Safari hears through the Mac's microphone, opened by FSB's
 * native side and read by the extension's worker a few frames at a time. This
 * builds safari/Tests/MicFrames/main.swift with the shipped
 * safari/FSB/Shared/MicFrames.swift and runs it: the part that needs no
 * microphone, which is the part that decides what the worker receives.
 *
 * Locks:
 *   1. the sound is cut into whole 20 ms frames (16 kHz, 16-bit, 640 bytes);
 *   2. a read gives the frames after the reader's last one, in order, a limit at most;
 *   3. a reader that falls behind loses the oldest frames and is told how many;
 *   4. five seconds without a question close the microphone, and not sooner;
 *   5. the level meter runs from -60 dBFS (0) to full scale (1) in decibels.
 *
 * macOS only (swiftc). Elsewhere it reports SKIP.
 *
 * Run: node tests/safari-native-mic-frames.test.js
 */

'use strict';

const { execFileSync, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');

if (process.platform !== 'darwin' || spawnSync('xcrun', ['--find', 'swiftc']).status !== 0) {
  console.log('SKIP: needs macOS with swiftc');
  process.exit(0);
}

let passed = 0;
let failed = 0;
function passAssert(cond, msg) {
  if (cond) { passed++; console.log('  PASS:', msg); }
  else { failed++; console.error('  FAIL:', msg); }
}
function passAssertSame(actual, expected, msg) {
  passAssert(JSON.stringify(actual) === JSON.stringify(expected), msg + ' (got ' + JSON.stringify(actual) + ')');
}
const near = (actual, expected) => typeof actual === 'number' && Math.abs(actual - expected) < 0.005;
const read = (seq, skipped, marks) => ({ bytes: marks.length * 640, marks, seq, skipped });

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'fsb-mic-'));
const binary = path.join(work, 'MicFramesHarness');
let report = null;
try {
  console.log('\n=== build the harness from the shipped Shared/MicFrames.swift ===');
  execFileSync('xcrun', ['swiftc', '-o', binary,
    path.join(ROOT, 'safari', 'FSB', 'Shared', 'MicFrames.swift'),
    path.join(ROOT, 'safari', 'Tests', 'MicFrames', 'main.swift')], { stdio: 'inherit' });
  passAssert(fs.existsSync(binary), 'harness built');
  const out = spawnSync(binary, [], { encoding: 'utf8', timeout: 60000 });
  try { report = JSON.parse((out.stdout || '').trim().split('\n').pop()); } catch (_e) {
    console.error('harness output:', out.stdout, out.stderr);
  }
} finally {
  fs.rmSync(work, { recursive: true, force: true });
}
passAssert(!!report, 'harness reported');
if (!report) process.exit(1);

console.log('\n=== 1. whole frames of 20 ms ===');
passAssertSame([report.sampleRate, report.frameSamples, report.frameBytes], [16000, 320, 640],
  '16 kHz, 320 samples, 640 bytes a frame');
passAssertSame(report.emptyRead, read(0, 0, []), 'nothing heard yet reads as nothing');
passAssertSame(report.madeByOneFrame, 1, 'one frame of bytes makes one frame');
passAssertSame(report.madeByTwoAndABit, 2, 'two frames and a bit make two');
passAssertSame(report.seqBeforeTheRest, 3, 'the bit is not a frame yet');
passAssertSame(report.madeByTheRest, 1, 'the rest of it completes the next');
passAssertSame(report.madeByNothing, 0, 'no bytes make no frame');
passAssertSame(report.seqAfterFour, 4, 'frames are numbered from 1');

console.log('\n=== 2. reads go on from the reader\'s last frame ===');
passAssertSame(report.readAll, read(4, 0, [1, 2, 3, 4]), 'all four, in order, the split one whole');
passAssertSame(report.readTwo, read(2, 0, [1, 2]), 'a limit of two gives the first two');
passAssertSame(report.readOn, read(4, 0, [3, 4]), 'and the next read gives the rest');
passAssertSame(report.readNothingNew, read(4, 0, []), 'a reader that has them all gets none');
passAssertSame(report.readAhead, read(4, 0, []), 'a reader ahead of the buffer is put back at its end');
passAssertSame(report.readNegative, read(1, 0, [1]), 'a negative position reads from the start');
passAssertSame(report.readNoLimit, read(0, 0, []), 'a limit of none gives none');

console.log('\n=== 3. a slow reader loses the oldest and is told ===');
passAssertSame(report.overflowFromStart, read(8, 3, [4, 5, 6, 7, 8]), 'five of eight are kept, three reported lost');
passAssertSame(report.overflowFromThree, read(5, 0, [4, 5]), 'a reader at the edge loses none');
passAssertSame(report.overflowKeptUp, read(8, 0, [7, 8]), 'a reader that kept up loses none');

console.log('\n=== 4. five quiet seconds close the microphone ===');
passAssertSame(report.idleLimit, 5, 'the limit is five seconds');
passAssertSame(report.idleAtLimit, false, 'not at five seconds');
passAssertSame(report.idlePastLimit, true, 'just after');
passAssertSame(report.idleAfterAsking, false, 'a question starts the five seconds again');
passAssertSame(report.idleAfterAskingLate, true, 'and they run out again');

console.log('\n=== 5. the level meter ===');
passAssertSame(report.levelEmpty, 0, 'no sound is 0');
passAssertSame(report.levelSilence, 0, 'silence is 0');
passAssertSame(report.levelFullScale, 1, 'full scale is 1');
passAssert(near(report.levelMinus20, 2 / 3), '-20 dBFS is two thirds (got ' + report.levelMinus20 + ')');
passAssert(near(report.levelMinus40, 1 / 3), '-40 dBFS is one third (got ' + report.levelMinus40 + ')');
passAssertSame(report.levelBelowFloor, 0, 'below -60 dBFS is 0');
passAssertSame(report.levelOddBytes, 1, 'a stray last byte is left out');

console.log('\n---');
console.log('passed:', passed, 'failed:', failed);
if (failed > 0) process.exit(1);
