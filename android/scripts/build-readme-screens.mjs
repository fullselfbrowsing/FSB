// Build the rotating README image from the app captures in docs/assets/screenshots.
// Run `node android/scripts/build-readme-screens.mjs` after replacing a capture.
// `node android/scripts/build-readme-screens.mjs --clip <light.mp4> <dark.mp4>` makes the short clip of the agent at work
// from two screen recordings of the phone, already cut to length.
// Needs ImageMagick 7 (`magick`), libwebp (`img2webp`, `cwebp`) and, for the clip, FFmpeg, for example from Homebrew.
// Adapted from scripts/build-readme-screens.mjs, which draws FSB's own README. That one fades between single
// browser windows; a phone is tall, so each frame here is a row of three.
import { execFile } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const run = promisify(execFile);

// The rows, in the order the image plays them. The still for reduced motion is the first one.
export const FRAMES = [
  ['acting', 'overview', 'approval'],
  ['sessions', 'player', 'safeguard'],
  ['pairing', 'vault', 'settings'],
];
export const THEMES = ['light', 'dark'];
export const MAX_BYTES = 1.5 * 1024 * 1024;
export const capture = (name, theme) => `docs/assets/screenshots/${name}${theme === 'dark' ? '-dark' : ''}.webp`;
export const rotating = theme => `docs/assets/readme-screens-${theme}.webp`;
export const still = theme => `docs/assets/readme-screens-still-${theme}.webp`;
// The clip under "What is FSB for Android?": shown 300 px wide, drawn at twice that for sharp screens.
export const CLIP_WIDTH = 300;
export const clip = theme => `docs/assets/readme-clip-${theme}.webp`;
export const clipStill = theme => `docs/assets/readme-clip-still-${theme}.webp`;

const WIDTH = 1280, HEIGHT = 840, PHONE = 388, RADIUS = 30, HOLD_MS = 3000, FADE_MS = 90;
const FADE_STEPS = [25, 50, 75];
const CLIP_PX = CLIP_WIDTH * 2, CLIP_FPS = 12, CLIP_STROKE = 3;

// The hairline around each phone is the product surface's own strong border, per theme.
const tokens = readFileSync(join(ROOT, 'design/tokens/product-surface.css'), 'utf8');
const borders = [...tokens.matchAll(/--fsb-border-strong:\s*([^;]+);/g)].map(m => m[1].trim());
const border = { light: borders[0], dark: borders[1] };

async function row(names, theme, out) {
  const gap = (WIDTH - PHONE * names.length) / (names.length - 1);
  const phones = names.flatMap((name, i) => [
    '(', join(ROOT, capture(name, theme)), '-resize', `${PHONE}x${HEIGHT}!`, '-alpha', 'set',
    '(', '-size', `${PHONE}x${HEIGHT}`, 'xc:none', '-fill', 'white',
    '-draw', `roundrectangle 0,0 ${PHONE - 1},${HEIGHT - 1} ${RADIUS},${RADIUS}`, ')',
    '-compose', 'DstIn', '-composite',
    '-fill', 'none', '-stroke', border[theme], '-strokewidth', '2',
    '-draw', `roundrectangle 1,1 ${PHONE - 2},${HEIGHT - 2} ${RADIUS},${RADIUS}`, ')',
    '-geometry', `+${Math.round(i * (PHONE + gap))}+0`, '-compose', 'over', '-composite',
  ]);
  await run('magick', ['-size', `${WIDTH}x${HEIGHT}`, 'xc:none', ...phones, out]);
}

async function build(theme) {
  const work = mkdtempSync(join(tmpdir(), 'fsb-readme-screens-'));
  try {
    const frames = FRAMES.map((_, i) => join(work, `row-${i}.png`));
    await Promise.all(FRAMES.map((names, i) => row(names, theme, frames[i])));
    const fades = await Promise.all(frames.flatMap((frame, i) => FADE_STEPS.map(async step => {
      const blend = join(work, `fade-${i}-${step}.png`);
      await run('magick', [frame, frames[(i + 1) % frames.length], '-compose', 'blend', '-define', `compose:args=${step}`, '-composite', blend]);
      return blend;
    })));
    await run('cwebp', ['-quiet', '-q', '88', '-m', '6', '-sharp_yuv', frames[0], '-o', join(ROOT, still(theme))]);
    for (let quality = 80; quality >= 50; quality -= 10) {
      // Each held row is a key frame, so it never keeps traces of the fade before it.
      const args = ['-loop', '0', '-kmin', String(FADE_STEPS.length), '-kmax', String(FADE_STEPS.length + 1),
        '-lossy', '-q', String(quality), '-m', '6', '-exact', '-sharp_yuv'];
      frames.forEach((frame, i) => {
        args.push('-d', String(HOLD_MS), frame);
        FADE_STEPS.forEach((_, s) => args.push('-d', String(FADE_MS), fades[i * FADE_STEPS.length + s]));
      });
      await run('img2webp', [...args, '-o', join(ROOT, rotating(theme))]);
      const size = statSync(join(ROOT, rotating(theme))).size;
      if (size <= MAX_BYTES) return `${rotating(theme)}: ${(size / 1024).toFixed(0)} KB at quality ${quality}`;
    }
    throw new Error(`${rotating(theme)} is over the ${MAX_BYTES} byte budget`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/** One recording to an animated WebP with the rotating image's corners and hairline, and its last frame as the still. */
async function buildClip(theme, video) {
  const work = mkdtempSync(join(tmpdir(), 'fsb-readme-clip-'));
  try {
    const { stdout } = await run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', video]);
    const [width, height] = stdout.trim().split(',').map(Number);
    const tall = Math.round((CLIP_PX * height) / width / 2) * 2;
    const radius = Math.round((CLIP_PX * RADIUS) / PHONE);
    const mask = join(work, 'mask.png'), line = join(work, 'line.png');
    await run('magick', ['-size', `${CLIP_PX}x${tall}`, 'xc:black', '-fill', 'white',
      '-draw', `roundrectangle 0,0 ${CLIP_PX - 1},${tall - 1} ${radius},${radius}`, mask]);
    await run('magick', ['-size', `${CLIP_PX}x${tall}`, 'xc:none', '-fill', 'none', '-stroke', border[theme], '-strokewidth', String(CLIP_STROKE),
      '-draw', `roundrectangle 1,1 ${CLIP_PX - 2},${tall - 2} ${radius},${radius}`, line]);
    await run('ffmpeg', ['-loglevel', 'error', '-i', video, '-i', mask, '-i', line, '-filter_complex',
      `[0:v]fps=${CLIP_FPS},scale=${CLIP_PX}:${tall}:flags=lanczos,format=rgba[v];[1:v]format=gray[m];[v][m]alphamerge[a];[a][2:v]overlay=format=auto`,
      join(work, 'frame-%04d.png')]);
    const frames = readdirSync(work).filter(name => name.startsWith('frame-')).sort().map(name => join(work, name));
    await run('cwebp', ['-quiet', '-q', '88', '-m', '6', '-sharp_yuv', frames.at(-1), '-o', join(ROOT, clipStill(theme))]);
    for (let quality = 60; quality >= 30; quality -= 10) {
      // Method 4, not 6: on this many frames 6 takes minutes and saves almost nothing.
      const args = ['-loop', '0', '-lossy', '-q', String(quality), '-m', '4', '-sharp_yuv'];
      for (const frame of frames) args.push('-d', String(Math.round(1000 / CLIP_FPS)), frame);
      await run('img2webp', [...args, '-o', join(ROOT, clip(theme))]);
      const size = statSync(join(ROOT, clip(theme))).size;
      if (size <= MAX_BYTES) return `${clip(theme)}: ${frames.length} frames, ${(size / 1024).toFixed(0)} KB at quality ${quality}`;
    }
    throw new Error(`${clip(theme)} is over the ${MAX_BYTES} byte budget`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const at = process.argv.indexOf('--clip');
  if (at > 0) {
    const videos = process.argv.slice(at + 1, at + 1 + THEMES.length);
    if (videos.length !== THEMES.length) throw new Error('--clip needs a light and a dark recording');
    for (const line of await Promise.all(THEMES.map((theme, i) => buildClip(theme, videos[i])))) console.log(line);
  } else {
    for (const line of await Promise.all(THEMES.map(build))) console.log(line);
  }
}
