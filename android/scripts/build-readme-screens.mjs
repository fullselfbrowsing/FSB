// Build the rotating README image from the app captures in docs/assets/screenshots.
// Run `node android/scripts/build-readme-screens.mjs` after replacing a capture.
// Needs ImageMagick 7 (`magick`) and libwebp (`img2webp`, `cwebp`), for example from Homebrew.
// The clip of the agent at work is the root README's, from scripts/build-readme-phones.mjs.
// Adapted from scripts/build-readme-screens.mjs, which draws FSB's own README. That one fades between single
// browser windows; a phone is tall, so each frame here is a row of three.
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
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

const WIDTH = 1280, HEIGHT = 840, PHONE = 388, RADIUS = 30, HOLD_MS = 3000, FADE_MS = 90;
const FADE_STEPS = [25, 50, 75];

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

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const line of await Promise.all(THEMES.map(build))) console.log(line);
}
