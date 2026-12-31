#!/usr/bin/env node
// Checks the voice lock's engine where it runs: the worker of the offscreen page,
// in Chrome for Testing. It asks for the signatures of four computed sounds and
// compares them with those of LiteRT's native engine, kept in
// tests/fixtures/voice-engine-signatures.json. Run it after an update of
// @litertjs/core. The model must be there (extension/assets/voice/), so it is not
// part of npm test.
//
//   npm run build && node scripts/voice-lock-engine-check.mjs [--pieces 200]
//
// --pieces is how many sounds it times. Chrome for Testing is found as in
// scripts/perf/rig.mjs, which with Node 20 also needs the packages of mcp/. The
// check works in a throwaway copy of the extension and reaches no server.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { copyExtension, launchRigChrome } from './perf/rig.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const SOUNDS = path.join(root, 'android/app/src/test/resources/voicelock');
const SIGNATURES = path.join(root, 'tests/fixtures/voice-engine-signatures.json');
// Two engines round differently in the last digits. A signature further off than
// this shows a mistake.
const ALIKE = 0.9999;

const stored = (name) => {
  const bytes = fs.readFileSync(path.join(SOUNDS, `${name}.s16`));
  return Float32Array.from({ length: bytes.length / 2 }, (_, i) => bytes.readInt16LE(2 * i) / 32768);
};

/** The sounds, as computed: two that are stored for the phone's tests, and two made from the first. */
export function sounds() {
  const hum = stored('hum');
  return {
    hum,
    hiss: stored('hiss'),
    'hum, backwards': hum.slice().reverse(),
    'hum, a quarter higher': hum.map((_, i) => {
      const at = (i * 1.25) % (hum.length - 1);
      const left = Math.floor(at);
      return hum[left] + (hum[left + 1] - hum[left]) * (at - left);
    }),
  };
}

export const encoded = (numbers) => Buffer.from(numbers.buffer, numbers.byteOffset, numbers.byteLength).toString('base64');

export function decoded(text) {
  const bytes = Buffer.from(text, 'base64');
  return Float32Array.from({ length: bytes.length / 4 }, (_, i) => bytes.readFloatLE(4 * i));
}

/** How alike two signatures are: 1 when they point the same way. */
export function alike(a, b) {
  let ab = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < b.length; i++) {
    ab += a[i] * b[i];
    aa += a[i] * a[i];
    bb += b[i] * b[i];
  }
  return ab / Math.sqrt(aa * bb);
}

// Runs in the offscreen page. It answers in base64, which keeps every digit.
async function inPage(pieces, times) {
  const parse = (text) => new Float32Array(Uint8Array.from(atob(text), (c) => c.charCodeAt(0)).buffer);
  const print = (values) => values && btoa(String.fromCharCode(...new Uint8Array(values.buffer, values.byteOffset, values.byteLength)));
  const speaker = globalThis.FsbVoiceSpeaker.createSpeaker();
  const ask = (piece) => new Promise((done) => { speaker.ask(piece, done); });
  const begun = performance.now();
  speaker.warm();
  const all = pieces.map(parse);
  const first = await ask(all[0]);
  const loading = performance.now() - begun;
  const prints = [first];
  for (const piece of all.slice(1)) prints.push(await ask(piece));
  const each = [];
  for (let i = 0; i < times && first; i++) {
    const at = performance.now();
    await ask(all[i % all.length]);
    each.push(performance.now() - at);
  }
  speaker.close();
  // A second speaker, as when voice begins again.
  const again = globalThis.FsbVoiceSpeaker.createSpeaker();
  const second = await new Promise((done) => { again.ask(all[0], done); });
  again.close();
  each.sort((a, b) => a - b);
  return { prints: prints.map(print), second: print(second), loading, each: [0.5, 0.9, 0.999].map((part) => each[Math.floor(part * each.length)]) };
}

/** Opens the offscreen page and gives the debugging session with it. On a busy computer either can go away meanwhile. */
async function offscreenPage(chrome) {
  for (let left = 5; ; left--) {
    try {
      const page = await chrome.worker('ensureLatticeOffscreen().then(() => chrome.runtime.getURL("offscreen/lattice-host.html"))');
      const { targetInfos } = await chrome.cdp('Target.getTargets');
      const target = targetInfos.find((info) => info.url === page);
      if (!target) throw new Error('the offscreen page did not open');
      return (await chrome.cdp('Target.attachToTarget', { targetId: target.targetId, flatten: true })).sessionId;
    } catch (error) {
      if (!left) throw error;
      await sleep(500);
    }
  }
}

async function main() {
  const at = process.argv.indexOf('--pieces');
  const times = at > 0 ? Number(process.argv[at + 1]) : 200;
  if (!Number.isInteger(times) || times < 1) throw new Error('--pieces takes a whole number');
  if (!require('./voice-engine.cjs').check()) {
    throw new Error(`the voice lock's model is not here: extension/${require('./voice-engine.cjs').MODEL}`);
  }
  const kept = JSON.parse(fs.readFileSync(SIGNATURES, 'utf8'));
  const made = sounds();
  const names = Object.keys(made);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fsb-voice-engine-'));
  let chrome = null;
  try {
    const extensionDir = copyExtension({ to: path.join(dir, 'extension') });
    chrome = await launchRigChrome({ dir, extensionDir });
    const sessionId = await offscreenPage(chrome);
    const { result, exceptionDetails } = await chrome.cdp('Runtime.evaluate', {
      expression: `(${inPage})(${JSON.stringify(names.map((name) => encoded(made[name])))}, ${times})`,
      awaitPromise: true, returnByValue: true,
    }, sessionId);
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);

    const { prints, second, loading, each } = result.value;
    let wrong = 0;
    const told = (name, print, reference) => {
      const likeness = print ? alike(decoded(print), decoded(reference)) : null;
      const right = likeness !== null && likeness >= ALIKE;
      if (!right) wrong++;
      console.log(`${right ? 'ok   ' : 'WRONG'} ${name}: ${print ? likeness.toFixed(7) : 'no answer'}`);
    };
    names.forEach((name, i) => told(name, prints[i], kept.signatures[name]));
    told(`${names[0]}, from a second speaker`, second, kept.signatures[names[0]]);
    console.log(`${chrome.version}, LiteRT.js ${require('@litertjs/core/package.json').version}: loaded and first answer ${Math.round(loading)} ms`
      + (prints[0] ? `, then ${each.map((ms) => ms.toFixed(1)).join(' / ')} ms a piece (median / 90% / longest of ${times})` : ''));
    if (wrong) throw new Error(`${wrong} signature(s) differ from the native engine's`);
  } finally {
    if (chrome) await chrome.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  // It leaves by itself: on a busy computer a part of Chrome can outlive its
  // window for minutes, and Node would wait for it.
  main().then(() => process.exit(0), (error) => {
    console.error(`voice-lock-engine-check: ${error.message}`);
    process.exit(1);
  });
}
