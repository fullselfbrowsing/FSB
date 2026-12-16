// Build the rotating README hero from the screenshot captures in docs/assets/screenshots.
// Run locally with `node scripts/build-readme-screens.mjs` after replacing a capture.
// Needs ImageMagick 7 (`magick`) and libwebp (`img2webp`), for example from Homebrew.
// CI does not run this script. The parity test checks the committed WebPs instead.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT } from './build-benchmark-assets.mjs';

// The order the hero plays. The reduced-motion still in the README is the first one.
export const SCREENS = ['onboarding', 'connect-agent', 'dashboard', 'site-knowledge', 'vault', 'advanced-settings'];
export const MAX_BYTES = 1.5 * 1024 * 1024;
const WIDTH = 1280, HEIGHT = 840, RADIUS = 16, HOLD_MS = 3000, FADE_MS = 90;
const FADE_STEPS = [25, 50, 75];

const palette = readFileSync(join(ROOT, 'design-system/tokens/colors.css'), 'utf8');
const token = (block, name) => palette.match(block)[1].match(new RegExp(`--${name}:\\s*([^;]+);`))[1].trim();
const borders = {
  dark: token(/:root\s*\{([^}]+)}/, 'border-hover'),
  light: token(/\[data-theme="light"\]\s*\{([^}]+)}/, 'border-hover'),
};

const run = (command, args) => execFileSync(command, args, { stdio: ['ignore', 'ignore', 'pipe'] });

function build(theme, quality) {
  const work = mkdtempSync(join(tmpdir(), 'fsb-readme-screens-'));
  try {
    const frames = SCREENS.map((name, i) => {
      const source = join(ROOT, 'docs/assets/screenshots', `${name}${theme === 'dark' ? '-dark' : ''}.webp`);
      const frame = join(work, `screen-${i}.png`);
      run('magick', [
        source, '-resize', `${WIDTH}x${HEIGHT}!`,
        '(', '-size', `${WIDTH}x${HEIGHT}`, 'xc:none', '-fill', 'white',
        '-draw', `roundrectangle 0,0 ${WIDTH - 1},${HEIGHT - 1} ${RADIUS},${RADIUS}`, ')',
        '-compose', 'DstIn', '-composite',
        '-fill', 'none', '-stroke', borders[theme], '-strokewidth', '2',
        '-draw', `roundrectangle 1,1 ${WIDTH - 2},${HEIGHT - 2} ${RADIUS},${RADIUS}`,
        frame,
      ]);
      return frame;
    });
    // Each screen is a key frame, so a held screen never keeps traces of the fade before it.
    const keys = String(FADE_STEPS.length + 1);
    const args = ['-loop', '0', '-kmin', String(FADE_STEPS.length), '-kmax', keys, '-lossy', '-q', String(quality), '-m', '6', '-exact', '-sharp_yuv'];
    frames.forEach((frame, i) => {
      args.push('-d', String(HOLD_MS), frame);
      const next = frames[(i + 1) % frames.length];
      for (const step of FADE_STEPS) {
        const blend = join(work, `fade-${i}-${step}.png`);
        run('magick', [frame, next, '-compose', 'blend', '-define', `compose:args=${step}`, '-composite', blend]);
        args.push('-d', String(FADE_MS), blend);
      }
    });
    const out = join(ROOT, 'docs/assets', `readme-screens-${theme}.webp`);
    run('img2webp', [...args, '-o', out]);
    return statSync(out).size;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

function main() {
  for (const theme of ['light', 'dark']) {
    let quality = 80, size = build(theme, quality);
    while (size > MAX_BYTES && quality > 50) size = build(theme, quality -= 10);
    if (size > MAX_BYTES) throw new Error(`readme-screens-${theme}.webp is ${size} bytes, over the ${MAX_BYTES} byte budget`);
    console.log(`docs/assets/readme-screens-${theme}.webp: ${(size / 1024).toFixed(0)} KB at quality ${quality}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
