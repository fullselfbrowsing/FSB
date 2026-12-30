// Build the README's two Android clips, setup and demo, from the showcase's own clips, for the README in each language.
// Run locally after recording clips with scripts/build-android-clips.mjs:
//
//   node scripts/build-readme-phones.mjs                          every language
//   node scripts/build-readme-phones.mjs --lang de,fr --clip demo    only these; also --theme dark
//
// Needs FFmpeg, libavif (`avifenc`) and libwebp (`cwebp`), for example from Homebrew, and Chrome for Testing (see AGENTS.md).
// CI does not run this script. The parity test checks the committed files instead.
//
// The clips are AVIF, not WebP. To show one frame of an animated WebP, Safari draws every frame before it again, so a clip
// of this length starts at full speed and ends at a few frames per second. In an AVIF it only goes back to the last key frame.
//
// On the site the time, the date and the clock's hands are drawn live over these clips, so the clips
// themselves have an empty status bar and an empty clock. A README cannot draw anything live. This
// draws a fixed time in, with the sizes and curves of the site's Android page, and the same flat phone.
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { openRecorder } from './android-clips/recorder.mjs';
import { LANGUAGES, direction, wordsFor } from './android-clips/words.mjs';
import { ROOT } from './build-benchmark-assets.mjs';

const run = promisify(execFile);
const read = path => readFileSync(join(ROOT, path), 'utf8');

export const THEMES = ['light', 'dark'];
// The clips run at 60 frames per second. Every second frame keeps the motion even.
export const FPS = 30;
// Frames from one key frame to the next. At 30, two clips side by side already fell behind in Safari.
export const KEY_EVERY = 15;
export const MAX_BYTES = 2.5 * 1024 * 1024;
// Shown 220 px wide, drawn at twice that for sharp screens.
export const SHOWN_WIDTH = 220;
// `still` is the second that readers who turn motion off see: the code just read, and the agent at work.
export const CLIPS = {
  setup: { source: 'onboarding', time: '10:08', still: 11.6 },
  demo: { source: 'home', time: '10:10', still: 6, date: 15 },
};
// English has no folder of its own. A language without clips shows the English ones.
const folder = locale => locale !== 'en' && LANGUAGES.includes(locale) ? `${locale}/` : '';
export const clip = (name, theme, locale = 'en') => `docs/assets/${folder(locale)}android-${name}-${theme}.avif`;
export const still = (name, theme, locale = 'en') => `docs/assets/${folder(locale)}android-${name}-still-${theme}.webp`;

// The phone, in parts of its width as on the site, rounded to whole pixels where the clip meets the frame.
const EDGE = 4, PAD = 8;
export const WIDTH = SHOWN_WIDTH * 2;
const PHONE = WIDTH - 2 * EDGE;
const SCREEN = { width: PHONE - 2 * PAD, height: 2 * Math.round((PHONE - 2 * PAD) * 1664 / 768 / 2) };
export const HEIGHT = SCREEN.height + 2 * PAD;
// So many clips build at once, and share the processors.
const LANES = 4;
const JOBS = Math.max(1, Math.floor(availableParallelism() / LANES));
// Everything on the screen is measured in pixels of the clip, which counts as 384 wide.
const onScreen = `translate(${EDGE + PAD} ${PAD}) scale(${SCREEN.width / 384})`;
// In Hebrew and Arabic the screen in the clip is mirrored, so what is drawn over it is too. Text starts on the right there by itself.
const across = (locale, x, width = 0) => direction(locale) === 'rtl' ? 384 - x - width : x;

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

const rounded = (x, y, w, h, r) => `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1-${r} ${r}h-${w - 2 * r}a${r} ${r} 0 0 1-${r}-${r}v-${h - 2 * r}a${r} ${r} 0 0 1 ${r}-${r}z`;

/** The phone around the screen, its camera, and the status bar. */
function phone(theme, locale, time) {
  const glass = colour('glass', theme), rim = PHONE * 0.0055, lens = PHONE * 0.017;
  const key = (top, height, fill) => `<rect x="${EDGE + PHONE * 0.993}" y="${HEIGHT * top}" width="${PHONE * 0.016}" height="${HEIGHT * height}" rx="1" fill="${fill}"/>`;
  const fade = (id, from, to) => `<linearGradient id="${id}"><stop stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient>`;
  return `<defs>${fade('metal', colour('side-a', theme), colour('side-b', theme))}${fade('orange', token('primary-hover'), token('primary'))}
    <radialGradient id="lens" r=".707"><stop offset=".2" stop-color="#1b2436"/><stop offset=".45" stop-color="${glass}"/></radialGradient></defs>
  ${key(0.19, 0.13, 'url(#metal)')}${key(0.36, 0.075, 'url(#orange)')}
  <path fill="${glass}" fill-rule="evenodd" d="${rounded(EDGE, 0, PHONE, HEIGHT, PHONE * 0.02)}${rounded(EDGE + PAD, PAD, SCREEN.width, SCREEN.height, PHONE * 0.008)}"/>
  <path fill="none" stroke="${colour('rim', theme)}" stroke-width="${rim}" d="${rounded(EDGE + rim / 2, rim / 2, PHONE - rim, HEIGHT - rim, PHONE * 0.02 - rim / 2)}"/>
  <g transform="${onScreen}" color="${colour('ink', theme)}">
    <text x="${across(locale, 24)}" y="23.8" font-size="14" font-weight="600" fill="currentColor">${time}</text>
    <svg x="${across(locale, 320, 16)}" y="13" width="16" height="12" viewBox="0 0 17 13">${drawing('wifi')}</svg>
    <svg x="${across(locale, 342, 22)}" y="13" width="22" height="12" viewBox="0 0 22 12" fill="none">${drawing('cell').replace(/<path class="bolt"[^>]*>/, '').replace('width="15.1"', 'width="12.1"')}</svg>
  </g>
  <circle cx="${EDGE + PHONE / 2}" cy="${PHONE * 0.067}" r="${lens}" fill="url(#lens)"/>`;
}

/** Today on the calendar and the hands of the clock, or nothing while the clip is in another app. */
function widgets(theme, locale, { time, date }, seconds, length) {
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
  return `<defs><filter id="blur" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="${8 * away}"/></filter></defs>
  <g transform="${onScreen} translate(192 465.9) scale(${1 - 0.1 * away}) translate(-192 -465.9)" opacity="${opacity}"${away > 0.001 ? ' filter="url(#blur)"' : ''}>
    <text x="${across(locale, 39)}" y="136.4" font-size="13" font-weight="600" letter-spacing="${locale === 'ar' ? 0 : 0.26}" fill="${colour('tint', theme)}">${wordsFor(locale).weekday.toLocaleUpperCase(locale)}</text>
    <text x="${across(locale, 38.2)}" y="170.5" font-size="35" font-weight="300" fill="${ink}">${date}</text>
    <g transform="translate(${across(locale, 200, 160)} 112)" fill="none" stroke-linecap="round">${hand(hour, (hours % 12) * 30 + minutes / 2, 6.5, ink)}${hand(minute, minutes * 6, 5, ink)}${hand(sweep, second, 1.8, orange)}<circle cx="80" cy="80" r="3.4" fill="${orange}"/></g>
  </g>`;
}

async function build(recorder, { name, theme, locale }) {
  const { source, still: stillAt, ...shown } = CLIPS[name];
  const video = join(ROOT, `showcase/assets/android/${folder(locale)}${source}-${theme}.mp4`);
  const [moving, held] = [clip, still].map(file => join(ROOT, file(name, theme, locale)));
  const work = mkdtempSync(join(tmpdir(), 'fsb-readme-phone-'));
  const page = await recorder.open(pathToFileURL(join(ROOT, 'scripts/android-clips/readme.html')), { lang: locale, dir: direction(locale), theme, words: {} });
  try {
    await page.send('Emulation.setDeviceMetricsOverride', { width: WIDTH, height: HEIGHT, deviceScaleFactor: 1, mobile: false });
    await page.send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
    const around = phone(theme, locale, shown.time);
    const draw = async live => {
      await page.evaluate(`document.body.innerHTML = ${JSON.stringify(`<svg width="${WIDTH}" height="${HEIGHT}">${live}${around}</svg>`)}`);
      return page.picture();
    };
    const { stdout } = await run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=nb_frames,r_frame_rate', '-of', 'csv=p=0', video]);
    const [rate, total] = stdout.trim().split(',').map(value => Number(value.split('/')[0]));
    const step = rate / FPS;
    if (!Number.isInteger(step)) throw new Error(`${video} runs at ${rate} frames per second, which ${FPS} does not divide`);
    const count = Math.floor(total / step);

    const bare = await draw('');
    for (let i = 0; i < count; i += 1) {
      const live = shown.date ? widgets(theme, locale, shown, i / FPS, count / FPS) : '';
      writeFileSync(join(work, `phone-${i}.png`), live ? await draw(live) : bare);
    }
    // Laid over in planar RGB (gbrp), because FFmpeg 8.1 adds a row to the picture in the packed one. Marked as sRGB at the
    // end: a PNG that still says video gamma comes out of cwebp too light.
    await run('ffmpeg', ['-loglevel', 'error', '-i', video, '-framerate', String(FPS), '-i', join(work, 'phone-%d.png'), '-filter_complex',
      `[0:v]select='not(mod(n,${step}))',setpts=N/${FPS}/TB,scale=${SCREEN.width}:${SCREEN.height}:flags=lanczos+accurate_rnd+full_chroma_int,format=rgba,pad=${WIDTH}:${HEIGHT}:${EDGE + PAD}:${PAD}:color=black@0[clip];`
      + '[clip][1:v]overlay=format=gbrp,setparams=color_trc=iec61966-2-1', '-r', String(FPS), '-frames:v', String(count), '-start_number', '0', '-compression_level', '1', join(work, 'frame-%d.png')]);
    const frame = i => join(work, `frame-${i}.png`);

    mkdirSync(dirname(moving), { recursive: true });
    await run('cwebp', ['-quiet', '-q', '88', '-m', '4', '-sharp_yuv', '-exact', frame(Math.round(stillAt * FPS)), '-o', held]);
    // 4:2:0 colour and sRGB (1/13/6): full colour takes Safari twice as long to draw. Quality 60 looks no better beside the
    // source, and takes the setup clip over the budget in the languages with the most text.
    await run('avifenc', ['--fps', String(FPS), '-k', String(KEY_EVERY), '-q', '50', '--qalpha', '90', '-y', '420', '--cicp', '1/13/6', '-s', '6', '-j', String(JOBS),
      ...Array.from({ length: count }, (_, i) => frame(i)), moving], { maxBuffer: 1 << 26 });
    const size = statSync(moving).size;
    if (size > MAX_BYTES) throw new Error(`${moving} takes ${size} bytes, over the budget of ${MAX_BYTES}`);
    return `${clip(name, theme, locale)}: ${count} frames, ${(size / 1024).toFixed(0)} KB`;
  } finally {
    await page.close();
    rmSync(work, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values: args } = parseArgs({ options: { lang: { type: 'string' }, clip: { type: 'string' }, theme: { type: 'string' } } });
  const chosen = (given, known) => {
    const list = given?.split(',') ?? known;
    for (const one of list) if (!known.includes(one)) throw new Error(`${one} is not one of ${known.join(', ')}`);
    return list;
  };
  const work = chosen(args.lang, LANGUAGES).flatMap(locale => chosen(args.clip, Object.keys(CLIPS)).flatMap(name => chosen(args.theme, THEMES).map(theme => ({ name, theme, locale }))));
  const next = work.values();
  await Promise.all(Array.from({ length: Math.min(LANES, work.length) }, async () => {
    const recorder = await openRecorder();
    try { for (const job of next) console.log(await build(recorder, job)); } finally { await recorder.close(); }
  }));
}
