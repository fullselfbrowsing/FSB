#!/usr/bin/env node
// Records the two clips of the Android app in every language, dark and light, and the still that each starts with. The
// site plays them, and scripts/build-readme-phones.mjs turns them into the phones in the READMEs, so run that afterwards.
// English is in showcase/assets/android/, and every other language in a folder of its own below that.
//
//   node scripts/build-android-clips.mjs                                 the clips whose words have changed since
//   node scripts/build-android-clips.mjs --list                          names those clips, and records nothing
//   node scripts/build-android-clips.mjs --all                           every clip, after a change to how they look
//   node scripts/build-android-clips.mjs --lang de,fr --clip home        only these; also --theme dark
//   node scripts/build-android-clips.mjs --lang ar --frames 60,210 --to out    pictures of these frames instead
//
// The pages, their words and their fonts are in scripts/android-clips/. It stops when a word does not fit or a character
// has none of the phone's fonts. Needs FFmpeg with x264, cwebp, and Chrome for Testing (see AGENTS.md). --lanes says how
// many clips it records side by side.
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { openRecorder, RATE } from './android-clips/recorder.mjs';
import { CLIPS, LANGUAGES, clipWords, direction } from './android-clips/words.mjs';

const here = path => fileURLToPath(new URL(path, import.meta.url));
const OUT = here('../showcase/assets/android');
const MADE = here('android-clips/made.json');
const CHECK = readFileSync(here('android-clips/check.js'), 'utf8');
const THEMES = ['dark', 'light'];
// The setup clip has finer grain in its glow, which takes more bits for no visible gain.
const CRF = { home: 24, onboarding: 27 };

const { values: args } = parseArgs({ options: {
  all: { type: 'boolean' }, list: { type: 'boolean' }, lang: { type: 'string' }, clip: { type: 'string' }, theme: { type: 'string' },
  frames: { type: 'string' }, to: { type: 'string' }, lanes: { type: 'string', default: '4' },
} });
const chosen = (given, known) => {
  const list = given?.split(',') ?? known;
  for (const one of list) if (!known.includes(one)) throw new Error(`${one} is not one of ${known.join(', ')}`);
  return list;
};

const made = existsSync(MADE) ? JSON.parse(readFileSync(MADE, 'utf8')) : {};
const mark = (clip, language) => createHash('sha256').update(JSON.stringify(clipWords(clip, language))).digest('hex').slice(0, 16);
const file = (clip, language, theme, type) => join(OUT, language === 'en' ? '' : language, `${clip}-${theme}.${type}`);
const picked = args.lang || args.clip || args.theme || args.frames;
const sets = chosen(args.clip, CLIPS).flatMap(clip => chosen(args.lang, LANGUAGES).map(language => ({ clip, language })))
  .filter(({ clip, language }) => args.all || (picked && !args.list) || made[clip]?.[language] !== mark(clip, language)
    || THEMES.some(theme => !existsSync(file(clip, language, theme, 'mp4')) || !existsSync(file(clip, language, theme, 'webp'))));

if (args.list) {
  for (const { clip, language } of sets) console.log(clip, language);
  process.exit();
}

/** What is wrong with the page as it stands: words that do not fit, and characters in a font that is not the phone's. */
async function faults(page) {
  const { wrong, lines } = await page.evaluate(CHECK);
  if (!lines) wrong.push('no words to be seen');
  const { root } = await page.send('DOM.getDocument', { depth: -1 });
  await page.send('CSS.enable');
  const look = async node => {
    if (node.children?.some(child => child.nodeType === 3 && child.nodeValue.trim()) && !['SCRIPT', 'STYLE', 'TITLE'].includes(node.nodeName)) {
      const { fonts } = await page.send('CSS.getPlatformFontsForNode', { nodeId: node.nodeId });
      for (const font of fonts) if (!font.isCustomFont) wrong.push(`"${node.children.map(child => child.nodeValue ?? '').join('').trim()}" is in ${font.familyName}`);
    }
    for (const child of node.children ?? []) await look(child);
  };
  await look(root);
  return wrong;
}

/** An encoder that takes a clip's pictures one by one. */
function film(path, clip) {
  const ffmpeg = spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'image2pipe', '-c:v', 'png', '-framerate', String(RATE), '-i', '-',
    // The filter has to name the colours: FFmpeg 8 takes them from the picture, and drops the options for what it does not say.
    '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,setparams=color_primaries=bt709:color_trc=bt709', '-c:v', 'libx264', '-preset', 'slow', '-tune', 'animation', '-crf', String(CRF[clip]),
    // A key frame every four seconds, for going back to a step.
    '-g', '240', '-threads', '4', '-map_metadata', '-1', '-movflags', '+faststart', path], { stdio: ['pipe', 'ignore', 'inherit'] });
  const done = once(ffmpeg, 'close').then(([code]) => { if (code) throw new Error(`ffmpeg stopped with ${code} on ${path}`); });
  return {
    async add(picture) { if (!ffmpeg.stdin.write(picture)) await Promise.race([once(ffmpeg.stdin, 'drain'), done]); },
    end() { ffmpeg.stdin.end(); return done; },
  };
}

async function record(recorder, { clip, language, theme }, scratch) {
  const page = await recorder.open(pathToFileURL(here(`android-clips/${clip}.html`)), { lang: language, dir: direction(language), theme, words: clipWords(clip, language) });
  try {
    const { frames, rests } = await page.evaluate('({ frames: clip.frames, rests: clip.rests })');
    const wanted = args.frames?.split(',').map(Number);
    const taken = join(scratch, `${clip}-${language}-${theme}`);
    const encoder = wanted ? null : film(`${taken}.mp4`, clip);
    for (let n = 0; n < (wanted ? Math.max(...wanted) + 1 : frames); n += 1) {
      await page.next();
      const wrong = rests.includes(n) ? await faults(page) : [];
      if (wrong.length) throw new Error(`${clip} ${language} ${theme}, frame ${n}:\n  ${wrong.join('\n  ')}`);
      if (wanted && n && !wanted.includes(n)) continue;
      const picture = await page.picture();
      if (n === 0) {
        await page.evaluate(`clip.first?.('data:image/png;base64,${picture.toString('base64')}')`);
        if (!wanted) writeFileSync(`${taken}.png`, picture);
      }
      if (wanted?.includes(n)) writeFileSync(join(args.to ?? '.', `${clip}-${language}-${theme}-${n}.png`), picture);
      await encoder?.add(picture);
    }
    if (wanted) return;
    await encoder.end();
    execFileSync('cwebp', ['-quiet', '-q', '90', `${taken}.png`, '-o', `${taken}.webp`]);
    mkdirSync(dirname(file(clip, language, theme, 'mp4')), { recursive: true });
    for (const type of ['mp4', 'webp']) renameSync(`${taken}.${type}`, file(clip, language, theme, type));
  } finally {
    await page.close();
  }
}

const work = sets.flatMap(set => chosen(args.theme, THEMES).map(theme => ({ ...set, theme })));
const left = new Map(sets.map(({ clip, language }) => [`${clip} ${language}`, chosen(args.theme, THEMES).length]));
if (args.to) mkdirSync(resolve(args.to), { recursive: true });
mkdirSync(OUT, { recursive: true });
// Beside the clips, so that a finished one only has to be renamed.
const scratch = mkdtempSync(join(OUT, '.recording-'));
const failed = [], started = Date.now();
try {
  const next = work[Symbol.iterator]();
  await Promise.all(Array.from({ length: Math.min(Number(args.lanes), work.length) }, async () => {
    const recorder = await openRecorder();
    try {
      for (const job of next) {
        const { clip, language, theme } = job;
        try { await record(recorder, job, scratch); } catch (error) { failed.push(error.message); console.error(error.message); continue; }
        console.log(`${clip} ${language} ${theme}, ${Math.round((Date.now() - started) / 1000)} s`);
        left.set(`${clip} ${language}`, left.get(`${clip} ${language}`) - 1);
        // Both themes are new, so the words in the clips are today's.
        if (args.frames || args.theme || left.get(`${clip} ${language}`)) continue;
        (made[clip] ??= {})[language] = mark(clip, language);
        writeFileSync(MADE, `${JSON.stringify(Object.fromEntries(CLIPS.map(name => [name, Object.fromEntries(LANGUAGES.filter(one => made[name]?.[one]).map(one => [one, made[name][one]]))])), null, 2)}\n`);
      }
    } finally { await recorder.close(); }
  }));
} finally { rmSync(scratch, { recursive: true, force: true }); }
if (failed.length) process.exit(1);
