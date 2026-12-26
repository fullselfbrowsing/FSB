// Build the README's two Android clips, setup and demo, from the showcase's own clips.
// Run locally with `node scripts/build-readme-phones.mjs` after replacing a clip in showcase/assets/android.
// Needs FFmpeg, librsvg (`rsvg-convert`) and libwebp (`cwebp`, `webpmux`), for example from Homebrew.
// CI does not run this script. The parity test checks the committed WebPs instead.
//
// On the site the time, the date and the clock's hands are drawn live over these clips, so the clips
// themselves have an empty status bar and an empty clock. A README cannot draw anything live. This
// draws a fixed time in, with the sizes and curves of the site's Android page, and the same flat phone.
import { execFile, spawn } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { ROOT } from './build-benchmark-assets.mjs';

const run = promisify(execFile);
const read = path => readFileSync(join(ROOT, path), 'utf8');

export const THEMES = ['light', 'dark'];
// The clips run at 60 frames per second. Every second frame keeps the motion even.
export const FPS = 30;
export const MAX_BYTES = 2.5 * 1024 * 1024;
// Shown 220 px wide, drawn at twice that for sharp screens.
export const SHOWN_WIDTH = 220;
// `still` is the second that readers who turn motion off see: the code just read, and the agent at work.
export const CLIPS = {
  setup: { source: 'onboarding', time: '10:08', still: 11.6 },
  demo: { source: 'home', time: '10:10', still: 6, day: 'Tuesday', date: 15 },
};
export const clip = (name, theme) => `docs/assets/android-${name}-${theme}.webp`;
export const still = (name, theme) => `docs/assets/android-${name}-still-${theme}.webp`;

// The phone, in parts of its width as on the site, rounded to whole pixels where the clip meets the frame.
const WIDTH = SHOWN_WIDTH * 2, EDGE = 4, PAD = 8;
const PHONE = WIDTH - 2 * EDGE;
const SCREEN = { width: PHONE - 2 * PAD, height: 2 * Math.round((PHONE - 2 * PAD) * 1664 / 768 / 2) };
const HEIGHT = SCREEN.height + 2 * PAD;
// Clips are drawn block by block, in the blocks of 16 pixels that WebP compresses.
const BLOCK = 16, MARGIN = 8, COLUMNS = Math.ceil(WIDTH / BLOCK), ROWS = Math.ceil(HEIGHT / BLOCK);
const ALL = new Uint8Array(COLUMNS * ROWS).fill(1);
// Four clips build at once, so each takes a quarter of the processors.
const JOBS = Math.max(1, Math.floor(availableParallelism() / 4));
// Everything on the screen is measured in pixels of the clip, which counts as 384 wide.
const onScreen = `translate(${EDGE + PAD} ${PAD}) scale(${SCREEN.width / 384})`;

// The site's own sources, read only while drawing: the README's generator and its test import this file for its names.
const opened = new Map();
const open = path => opened.get(path) ?? opened.set(path, read(path)).get(path);
const page = file => open(`showcase/angular/src/app/pages/android/${file}`);
// The page sets a colour for dark first and, where it differs, for light after it.
const colour = (name, theme) => [...page('android-page.component.scss').matchAll(new RegExp(`--${name}: (#[0-9a-f]{6});`, 'g'))].at(theme === 'light' ? -1 : 0)[1];
const token = name => open('design-system/tokens/colors.css').match(new RegExp(`--${name}:\\s*(#[0-9a-f]{6});`))[1];
const inMarkup = pattern => page('android-page.component.html').match(new RegExp(pattern))[1];
const drawing = name => inMarkup(`<svg class="${name}"[^>]*>([\\s\\S]*?)</svg>`);
const moment = name => Number(page('live-screen.ts').match(new RegExp(`const ${name} = (\\d+);`))[1]);

const svg = body => `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" font-family="Roboto">${body}</svg>`;
const rounded = (x, y, w, h, r) => `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1-${r} ${r}h-${w - 2 * r}a${r} ${r} 0 0 1-${r}-${r}v-${h - 2 * r}a${r} ${r} 0 0 1 ${r}-${r}z`;

/** The phone around the screen, its camera, and the status bar. */
function phone(theme, time) {
  const glass = colour('glass', theme), rim = PHONE * 0.0055, lens = PHONE * 0.017;
  const key = (top, height, fill) => `<rect x="${EDGE + PHONE * 0.993}" y="${HEIGHT * top}" width="${PHONE * 0.016}" height="${HEIGHT * height}" rx="1" fill="${fill}"/>`;
  const fade = (id, from, to) => `<linearGradient id="${id}"><stop stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient>`;
  return svg(`<defs>${fade('metal', colour('side-a', theme), colour('side-b', theme))}${fade('orange', token('primary-hover'), token('primary'))}
    <radialGradient id="lens" r=".707"><stop offset=".2" stop-color="#1b2436"/><stop offset=".45" stop-color="${glass}"/></radialGradient></defs>
  ${key(0.19, 0.13, 'url(#metal)')}${key(0.36, 0.075, 'url(#orange)')}
  <path fill="${glass}" fill-rule="evenodd" d="${rounded(EDGE, 0, PHONE, HEIGHT, PHONE * 0.02)}${rounded(EDGE + PAD, PAD, SCREEN.width, SCREEN.height, PHONE * 0.008)}"/>
  <path fill="none" stroke="${colour('rim', theme)}" stroke-width="${rim}" d="${rounded(EDGE + rim / 2, rim / 2, PHONE - rim, HEIGHT - rim, PHONE * 0.02 - rim / 2)}"/>
  <g transform="${onScreen}" color="${colour('ink', theme)}">
    <text x="24" y="23.8" font-size="14" font-weight="600" fill="currentColor">${time}</text>
    <svg x="320" y="13" width="16" height="12" viewBox="0 0 17 13">${drawing('wifi')}</svg>
    <svg x="342" y="13" width="22" height="12" viewBox="0 0 22 12" fill="none">${drawing('cell').replace(/<path class="bolt"[^>]*>/, '').replace('width="15.1"', 'width="12.1"')}</svg>
  </g>
  <circle cx="${EDGE + PHONE / 2}" cy="${PHONE * 0.067}" r="${lens}" fill="url(#lens)"/>`);
}

/** Today on the calendar and the hands of the clock, or nothing while the clip is in another app. */
function widgets(theme, { time, day, date }, seconds, length) {
  // The curve of onFrame() in live-screen.ts.
  const clamp = value => Math.min(1, Math.max(0, value)), returnsAt = moment('RETURNS_AT');
  const back = clamp((seconds * 1000 - returnsAt) / 560);
  const away = (1 - (1 - clamp((seconds * 1000 - moment('LEAVES_AT')) / 520)) ** 4) * (1 - (back < 0.5 ? 4 * back ** 3 : 1 - (2 - 2 * back) ** 3 / 2));
  const opacity = clamp(1 - away / 0.4);
  if (!opacity) return '';
  const [hours, minutes] = time.split(':').map(Number);
  // The second hand runs on from the end of the clip into its start, and makes up the difference while it is hidden.
  const second = 6 * (20 + (seconds * 1000 < returnsAt ? seconds + length : seconds));
  const ink = colour('plate-ink', theme), orange = token('primary');
  const hand = (path, angle, width, stroke) => `<path d="${path}" transform="rotate(${angle} 80 80)" stroke="${stroke}" stroke-width="${width}"/>`;
  const [hour, minute, sweep] = ['hour', 'minute', 'second'].map(name => inMarkup(`<path class="${name}" d="([^"]+)"`));
  return svg(`<defs><filter id="blur" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="${8 * away}"/></filter></defs>
  <g transform="${onScreen} translate(192 465.9) scale(${1 - 0.1 * away}) translate(-192 -465.9)" opacity="${opacity}"${away > 0.001 ? ' filter="url(#blur)"' : ''}>
    <text x="39" y="136.4" font-size="13" font-weight="600" letter-spacing=".26" fill="${colour('tint', theme)}">${day.toUpperCase()}</text>
    <text x="38.2" y="170.5" font-size="35" font-weight="300" fill="${ink}">${date}</text>
    <g transform="translate(200 112)" fill="none" stroke-linecap="round">${hand(hour, (hours % 12) * 30 + minutes / 2, 6.5, ink)}${hand(minute, minutes * 6, 5, ink)}${hand(sweep, second, 1.8, orange)}<circle cx="80" cy="80" r="3.4" fill="${orange}"/></g>
  </g>`);
}

/** The composed frames, as raw RGBA. */
async function* frames(args) {
  const ffmpeg = spawn('ffmpeg', ['-loglevel', 'error', ...args, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { stdio: ['ignore', 'pipe', 'inherit'] });
  const ended = new Promise((resolve, reject) => ffmpeg.on('error', reject).on('close', code => (code ? reject(new Error(`ffmpeg ended with code ${code}`)) : resolve())));
  let frame = Buffer.alloc(WIDTH * HEIGHT * 4), filled = 0;
  for await (const chunk of ffmpeg.stdout) {
    for (let at = 0; at < chunk.length;) {
      const taken = chunk.copy(frame, filled, at);
      at += taken;
      filled += taken;
      if (filled < frame.length) continue;
      yield frame;
      frame = Buffer.alloc(WIDTH * HEIGHT * 4);
      filled = 0;
    }
  }
  await ended;
}

/** The changed blocks in a box, as runs of pixels in the frame and in the box, with `margin` pixels around each block. */
function* runs({ x, y, width, height }, dirty, margin) {
  for (let block = 0; block < dirty.length; block++) {
    if (!dirty[block]) continue;
    const left = (block % COLUMNS) * BLOCK, top = (block / COLUMNS | 0) * BLOCK;
    const from = Math.max(x, left - margin), to = Math.min(x + width, left + BLOCK + margin);
    for (let line = Math.max(y, top - margin); line < Math.min(y + height, top + BLOCK + margin); line++) {
      yield { at: (line * WIDTH + from) * 4, end: (line * WIDTH + to) * 4, inBox: ((line - y) * width + from - x) * 4 };
    }
  }
}

/**
 * Part of a frame as a PAM image, see-through where a block has not changed. A few pixels around each changed block keep
 * their colour under that transparency: right next to blank ones, WebP would leave a seam along the block's edge.
 */
function part(frame, box, dirty) {
  const pixels = Buffer.alloc(box.width * box.height * 4);
  for (const { at, end, inBox } of runs(box, dirty, MARGIN)) frame.copy(pixels, inBox, at, end);
  for (let alpha = 3; alpha < pixels.length; alpha += 4) pixels[alpha] = 0;
  for (const { at, end, inBox } of runs(box, dirty, 0)) frame.copy(pixels, inBox, at, end);
  return Buffer.concat([Buffer.from(`P7\nWIDTH ${box.width}\nHEIGHT ${box.height}\nDEPTH 4\nMAXVAL 255\nTUPLTYPE RGB_ALPHA\nENDHDR\n`), pixels]);
}

async function cwebp(image, quality, out) {
  // Method 4, not 6: 6 takes forty times as long and saves two percent.
  const running = run('cwebp', ['-quiet', '-q', String(quality), '-m', '4', '-sharp_yuv', '-exact', '-o', out, '--', '-']);
  running.child.stdin.end(image);
  await running;
}

/**
 * Marks the blocks that differ from what the clip last drew there. img2webp compares each frame with the one before it
 * instead, so a slow fade never counts as a change there and leaves stains. Once a block has come to rest, it is held to
 * a stricter measure one time, so nothing of a fade stays behind on a screen that has settled.
 */
function changes(frame, before, drawn, rest) {
  const dirty = new Uint8Array(COLUMNS * ROWS);
  for (let block = 0; block < dirty.length; block++) {
    const left = (block % COLUMNS) * BLOCK, top = (block / COLUMNS | 0) * BLOCK;
    const right = Math.min(left + BLOCK, WIDTH), bottom = Math.min(top + BLOCK, HEIGHT);
    let moved = 0, most = 0, sum = 0;
    for (let y = top; y < bottom; y++) {
      for (let x = left, at = (y * WIDTH + left) * 4; x < right; x++, at += 4) {
        for (let channel = at; channel < at + 3; channel++) {
          const difference = frame[channel] - drawn[channel];
          sum += difference;
          most = Math.max(most, difference, -difference);
          moved = Math.max(moved, Math.abs(frame[channel] - before[channel]));
        }
      }
    }
    rest[block] = moved > 3 ? 0 : rest[block] + 1;
    const [spot, average] = rest[block] === 10 ? [6, 1] : [10, 1.5];
    if (most > spot || Math.abs(sum) > average * (right - left) * (bottom - top) * 3) dirty[block] = 1;
  }
  return dirty;
}

/** The box around the changed blocks and one more block on each side, or null when nothing changed. */
function around(dirty) {
  const at = [...dirty.keys()].filter(block => dirty[block]);
  if (!at.length) return null;
  const columns = at.map(block => block % COLUMNS), rows = at.map(block => block / COLUMNS | 0);
  const x = Math.max(0, Math.min(...columns) - 1) * BLOCK, y = Math.max(0, Math.min(...rows) - 1) * BLOCK;
  return { x, y, width: Math.min((Math.max(...columns) + 2) * BLOCK, WIDTH) - x, height: Math.min((Math.max(...rows) + 2) * BLOCK, HEIGHT) - y };
}

/** Draws each frame's changed blocks over the ones before, and puts the parts together as one animation. */
async function encode(source, quality, work, out) {
  const parts = [], jobs = new Set(), drawn = Buffer.alloc(WIDTH * HEIGHT * 4), rest = new Uint16Array(COLUMNS * ROWS);
  let i = 0, wholeAt = -FPS, before = drawn;
  for await (const frame of source) {
    const lasts = Math.round((i + 1) * 1000 / FPS) - Math.round(i * 1000 / FPS);
    const dirty = changes(frame, before, drawn, rest);
    // A cut to another screen is drawn whole, which also gives a browser a place to pick the clip up from.
    const whole = !i || (i - wholeAt >= FPS && dirty.reduce((sum, block) => sum + block) > dirty.length * 0.6);
    if (whole) {
      dirty.fill(1);
      wholeAt = i;
    }
    const box = around(dirty);
    if (box) {
      const file = join(work, `part-${i}.webp`);
      const job = cwebp(part(frame, box, dirty), quality, file).finally(() => jobs.delete(job));
      jobs.add(job);
      parts.push({ file, box, lasts, whole });
      for (const { at, end } of runs(box, dirty, 0)) frame.copy(drawn, at, at, end);
      if (jobs.size >= JOBS) await Promise.race(jobs);
    } else {
      parts.at(-1).lasts += lasts;
    }
    before = frame;
    i++;
  }
  await Promise.all(jobs);
  await run('webpmux', [...parts.flatMap(({ file, box, lasts, whole }) => ['-frame', file, `+${lasts}+${box.x}+${box.y}+0${whole ? '-' : '+'}b`]),
    '-loop', '0', '-bgcolor', '0,0,0,0', '-o', out]);
  return i;
}

async function build(name, theme) {
  const { source, still: stillAt, ...shown } = CLIPS[name];
  const video = join(ROOT, `showcase/assets/android/${source}-${theme}.mp4`);
  const work = mkdtempSync(join(tmpdir(), 'fsb-readme-phone-'));
  try {
    // Roboto, the clips' own font, comes from the app's design files.
    writeFileSync(join(work, 'fonts.conf'), `<?xml version="1.0"?><fontconfig><dir>${join(ROOT, 'android/design/phone/html/assets')}</dir><cachedir>${join(work, 'fonts')}</cachedir></fontconfig>`);
    const env = { ...process.env, PANGOCAIRO_BACKEND: 'fontconfig', FONTCONFIG_FILE: join(work, 'fonts.conf') };
    const draw = async (body, file) => {
      writeFileSync(`${file}.svg`, body);
      await run('rsvg-convert', ['-o', `${file}.png`, `${file}.svg`], { env });
    };
    const { stdout } = await run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=nb_frames,r_frame_rate', '-of', 'csv=p=0', video]);
    const [rate, total] = stdout.trim().split(',').map(value => Number(value.split('/')[0]));
    const step = rate / FPS;
    if (!Number.isInteger(step)) throw new Error(`${video} runs at ${rate} frames per second, which ${FPS} does not divide`);
    const count = Math.floor(total / step);

    await draw(phone(theme, shown.time), join(work, 'phone'));
    await draw(svg(''), join(work, 'empty'));
    const queue = Array.from({ length: count }, (_, i) => i).values();
    await Promise.all(Array.from({ length: JOBS }, async () => {
      for (const i of queue) {
        const body = shown.day ? widgets(theme, shown, i / FPS, count / FPS) : '', file = join(work, `live-${i}`);
        if (body) await draw(body, file);
        else copyFileSync(join(work, 'empty.png'), `${file}.png`);
      }
    }));
    const composed = () => frames(['-i', video, '-framerate', String(FPS), '-i', join(work, 'live-%d.png'), '-i', join(work, 'phone.png'), '-filter_complex',
      `[0:v]select='not(mod(n,${step}))',setpts=N/${FPS}/TB,scale=${SCREEN.width}:${SCREEN.height}:flags=lanczos+accurate_rnd+full_chroma_int,format=rgba,pad=${WIDTH}:${HEIGHT}:${EDGE + PAD}:${PAD}:color=black@0[clip];`
      + '[clip][1:v]overlay=format=rgb[live];[live][2:v]overlay=format=rgb', '-r', String(FPS), '-frames:v', String(count)]);

    let at = 0;
    for await (const frame of composed()) {
      if (at++ === Math.round(stillAt * FPS)) await cwebp(part(frame, around(ALL), ALL), 88, join(ROOT, still(name, theme)));
    }
    for (let quality = 80; quality >= 65; quality -= 3) {
      const drawn = await encode(composed(), quality, work, join(ROOT, clip(name, theme)));
      if (drawn !== count) throw new Error(`${name} ${theme} has ${drawn} frames instead of ${count}`);
      const size = statSync(join(ROOT, clip(name, theme))).size;
      if (size <= MAX_BYTES) return `${clip(name, theme)}: ${(size / 1024).toFixed(0)} KB at quality ${quality}`;
    }
    throw new Error(`${clip(name, theme)} is over the ${MAX_BYTES} byte budget`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const all = Object.keys(CLIPS).flatMap(name => THEMES.map(theme => build(name, theme)));
  for (const line of await Promise.all(all)) console.log(line);
}
