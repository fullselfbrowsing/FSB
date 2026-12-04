#!/usr/bin/env node
/**
 * Writes the Safari container app's icon: the ten PNGs of
 * safari/FSB/FSB/Assets.xcassets/AppIcon.appiconset, and the picture the app's window shows,
 * safari/FSB/FSB/Resources/Icon.png.
 *
 *   node scripts/generate-safari-app-icons.mjs          rewrite whatever differs
 *   node scripts/generate-safari-app-icons.mjs --check  exit 1 if anything would change
 *
 * Artwork: extension/assets/fsb_logo_dark.png, the 1000 px master of the extension icon
 * (icon128.png is the same picture reduced). The lockup is read from it as drawn, so the F, S
 * and B keep their shapes and spacing. The version tag under it is left out: an app icon
 * outlives the version it would show, and the brand keeps versions out of fixed artwork.
 *
 * Shape: Apple's macOS icon grid. On a 1024 px canvas the tile is an 824 px square with
 * continuous corners of radius 185.4, centred, with 100 px of transparent margin on every
 * side. TILE_OUTLINE is that square as SwiftUI draws it,
 * RoundedRectangle(cornerRadius: 185.4, style: .continuous), printed on macOS 26.6. Under the
 * tile is the drop shadow of Apple's icon template: a 28 px blur (a Gaussian of sigma 14),
 * 12 px down, black at 50% (the values Apple's developer forums give for the template, thread
 * 670578). macOS 26 puts an icon whose shape it does not recognise on a grey tile. Probed on
 * macOS 26.6 through NSWorkspace, this icon showed as drawn, with or without the shadow, while
 * a round test icon was put on the grey tile.
 *
 * The lockup keeps its share of the tile: 401 of the logo's 1000 px, so about 330 of 824 here.
 * It is centred on the tile; in the logo it sat above the version tag. At SMALL px and below
 * the lockup is drawn at SMALL_SHARE of the tile's width instead, so the S and B still read as
 * letters in list views and menus; the hairline F fades at those sizes either way.
 *
 * Sizes: each slot that AppIcon.appiconset/Contents.json lists, 16 to 512 pt at 1x and 2x,
 * reduced from a 1024 px picture by area averaging in premultiplied alpha (reduce() in
 * generate-safari-toolbar-icons.mjs). Icon.png is the 256 px picture; the window shows it at
 * 128 CSS px.
 *
 * Not grey: Xcode's actool stores an icon set whose pixels are all grey as a monochrome image,
 * and macOS 26 puts a monochrome app icon on the grey tile too. Probed on macOS 26.6, the same
 * picture stored as RGB showed as drawn. So keepRgb() adds one level of blue to every visible
 * pixel, which keeps every file RGB and cannot be seen.
 *
 * No dependencies: PNG decoding and encoding come from scripts/build-icon-corners.mjs.
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { decodePng, encodePng, samePng } from './build-icon-corners.mjs';
import { reduce } from './generate-safari-toolbar-icons.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const LOGO = 'extension/assets/fsb_logo_dark.png';
export const ICON_SET = 'safari/FSB/FSB/Assets.xcassets/AppIcon.appiconset';
export const WINDOW_ICON = 'safari/FSB/FSB/Resources/Icon.png';
export const WINDOW_ICON_SIZE = 256;

export const CANVAS = 1024;
export const TILE = 824;
export const MARGIN = (CANVAS - TILE) / 2;
export const SHADOW = { blur: 14, offset: 12, opacity: 0.5 };
export const SMALL = 32;
export const SMALL_SHARE = 0.62;

// The tile's outline on its own 824 px square (see the header). Each corner is three cubic
// curves, joined by straight runs.
export const TILE_OUTLINE = [
  ['M', 824, 412],
  ['L', 824, 540.5855],
  ['C', 824, 622.194, 824, 662.9973, 810.1114, 706.921],
  ['C', 792.6563, 754.8784, 754.8784, 792.6563, 706.921, 810.1114],
  ['C', 662.9973, 824, 622.194, 824, 540.5855, 824],
  ['L', 283.4145, 824],
  ['C', 201.806, 824, 161.0027, 824, 117.079, 810.1114],
  ['C', 69.1216, 792.6563, 31.3437, 754.8784, 13.8886, 706.921],
  ['C', 0, 662.9973, 0, 622.194, 0, 540.5855],
  ['L', 0, 283.4145],
  ['C', 0, 201.806, 0, 161.0027, 13.8886, 117.079],
  ['C', 31.3437, 69.1216, 69.1216, 31.3437, 117.079, 13.8886],
  ['C', 161.0027, 0, 201.806, 0, 283.4145, 0],
  ['L', 540.5855, 0],
  ['C', 622.194, 0, 662.9973, 0, 706.921, 13.8886],
  ['C', 754.8784, 31.3437, 792.6563, 69.1216, 810.1114, 117.079],
  ['C', 824, 161.0027, 824, 201.806, 824, 283.4145],
  ['Z'],
];

const CURVE_STEPS = 64;   // line segments per cubic curve when the outline is flattened
const ROW_SAMPLES = 16;   // sub-rows per pixel row when the tile's coverage is measured

/** TILE_OUTLINE on the canvas, as a closed polygon of [x, y] points. */
export function tilePolygon() {
  const points = [];
  let at = null;
  for (const [op, ...v] of TILE_OUTLINE) {
    if (op === 'M' || op === 'L') {
      at = [v[0] + MARGIN, v[1] + MARGIN];
      points.push(at);
    } else if (op === 'C') {
      const [x0, y0] = at;
      const [x1, y1, x2, y2, x3, y3] = v.map((n) => n + MARGIN);
      for (let i = 1; i <= CURVE_STEPS; i++) {
        const t = i / CURVE_STEPS;
        const u = 1 - t;
        points.push([
          u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3,
          u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3,
        ]);
      }
      at = points[points.length - 1];
    }
  }
  return points;
}

/** How much of each canvas pixel the tile covers, 0-1. The tile is convex, so every sub-row
 *  crosses it in one span, and each pixel's share of that span is exact along x. */
export function tileCoverage() {
  const polygon = tilePolygon();
  const cover = new Float64Array(CANVAS * CANVAS);
  for (let y = 0; y < CANVAS; y++) {
    for (let k = 0; k < ROW_SAMPLES; k++) {
      const sy = y + (k + 0.5) / ROW_SAMPLES;
      let left = Infinity;
      let right = -Infinity;
      for (let i = 0; i < polygon.length; i++) {
        const [ax, ay] = polygon[i];
        const [bx, by] = polygon[(i + 1) % polygon.length];
        if ((ay <= sy && sy < by) || (by <= sy && sy < ay)) {
          const x = ax + ((sy - ay) * (bx - ax)) / (by - ay);
          left = Math.min(left, x);
          right = Math.max(right, x);
        }
      }
      if (!(right > left)) continue;
      for (let x = Math.max(0, Math.floor(left)); x < Math.min(CANVAS, Math.ceil(right)); x++) {
        const share = Math.min(right, x + 1) - Math.max(left, x);
        if (share > 0) cover[y * CANVAS + x] += share / ROW_SAMPLES;
      }
    }
  }
  return cover;
}

/** The logo's lockup: its ink box and its coverage (the logo is white ink on pure black). Rows
 *  of ink fall into two bands, the lockup and the version tag under it; only the first is
 *  kept. */
export function readLockup(png) {
  const { width, height, rgba } = decodePng(png);
  const ink = new Float64Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const [r, g, b, a] = rgba.subarray(i * 4, i * 4 + 4);
    if (a !== 255 || r !== g || g !== b) throw new Error(`${LOGO} is no longer opaque greyscale`);
    ink[i] = r / 255;
  }
  const bands = [];
  for (let y = 0; y < height; y++) {
    let any = false;
    for (let x = 0; x < width && !any; x++) any = ink[y * width + x] > 0;
    if (!any) continue;
    const last = bands[bands.length - 1];
    if (last && last.bottom === y - 1) last.bottom = y;
    else bands.push({ top: y, bottom: y });
  }
  if (bands.length !== 2) {
    throw new Error(`${LOGO}: expected the lockup and the version tag, found ${bands.length} bands of ink`);
  }
  const { top, bottom } = bands[0];
  let left = width;
  let right = -1;
  for (let y = top; y <= bottom; y++) {
    for (let x = 0; x < width; x++) {
      if (ink[y * width + x] > 0) {
        left = Math.min(left, x);
        right = Math.max(right, x);
      }
    }
  }
  return { width, height, ink, box: { left, right, top, bottom } };
}

/** The lockup's coverage of each canvas pixel, 0-1: its ink box centred on the canvas and as
 *  wide as `share` of the tile (by default its share of the logo), each pixel the area
 *  average of the logo under it. */
export function lockupCoverage(png, share = null) {
  const { width, ink, box } = readLockup(png);
  const logoShare = (box.right + 1 - box.left) / width;
  const scale = (TILE / width) * (share === null ? 1 : share / logoShare);
  const centreX = (box.left + box.right + 1) / 2;
  const centreY = (box.top + box.bottom + 1) / 2;
  const toLogoX = (x) => centreX + (x - CANVAS / 2) / scale;
  const toLogoY = (y) => centreY + (y - CANVAS / 2) / scale;
  const cover = new Float64Array(CANVAS * CANVAS);
  const x0 = Math.floor(CANVAS / 2 + (box.left - centreX) * scale) - 1;
  const x1 = Math.ceil(CANVAS / 2 + (box.right + 1 - centreX) * scale) + 1;
  const y0 = Math.floor(CANVAS / 2 + (box.top - centreY) * scale) - 1;
  const y1 = Math.ceil(CANVAS / 2 + (box.bottom + 1 - centreY) * scale) + 1;
  const area = 1 / (scale * scale);
  for (let y = y0; y < y1; y++) {
    const ly0 = toLogoY(y);
    const ly1 = toLogoY(y + 1);
    for (let x = x0; x < x1; x++) {
      const lx0 = toLogoX(x);
      const lx1 = toLogoX(x + 1);
      let sum = 0;
      for (let sy = Math.max(box.top, Math.floor(ly0)); sy <= Math.min(box.bottom, Math.ceil(ly1) - 1); sy++) {
        const wy = Math.min(ly1, sy + 1) - Math.max(ly0, sy);
        if (wy <= 0) continue;
        for (let sx = Math.max(box.left, Math.floor(lx0)); sx <= Math.min(box.right, Math.ceil(lx1) - 1); sx++) {
          const wx = Math.min(lx1, sx + 1) - Math.max(lx0, sx);
          if (wx > 0) sum += ink[sy * width + sx] * wx * wy;
        }
      }
      cover[y * CANVAS + x] = Math.min(1, sum / area);
    }
  }
  return cover;
}

/** The template's drop shadow: the tile's coverage moved down, blurred and faded (SHADOW). */
export function tileShadow(tile, { blur, offset, opacity } = SHADOW) {
  const radius = Math.ceil(blur * 3);
  const kernel = Array.from({ length: radius * 2 + 1 }, (_, i) => Math.exp(-((i - radius) ** 2) / (2 * blur * blur)));
  const total = kernel.reduce((a, b) => a + b, 0);
  const pass = (src, horizontal) => {
    const out = new Float64Array(CANVAS * CANVAS);
    for (let y = 0; y < CANVAS; y++) {
      for (let x = 0; x < CANVAS; x++) {
        let sum = 0;
        for (let k = -radius; k <= radius; k++) {
          const sx = horizontal ? x + k : x;
          const sy = horizontal ? y : y + k;
          if (sx < 0 || sy < 0 || sx >= CANVAS || sy >= CANVAS) continue;
          sum += src[sy * CANVAS + sx] * kernel[k + radius];
        }
        out[y * CANVAS + x] = sum / total;
      }
    }
    return out;
  };
  const shifted = new Float64Array(CANVAS * CANVAS);
  for (let y = offset; y < CANVAS; y++) shifted.set(tile.subarray((y - offset) * CANVAS, (y - offset + 1) * CANVAS), y * CANVAS);
  return pass(pass(shifted, true), false).map((v) => v * opacity);
}

/** A 1024 px icon, { width, height, rgba }: the black tile and its shadow, with the white
 *  lockup at `share` of the tile's width (null keeps the logo's proportion). */
export function appIcon(read = (relative) => readFileSync(path.join(ROOT, relative)), { share = null } = {}) {
  const tile = tileCoverage();
  const lockup = lockupCoverage(read(LOGO), share);
  const under = tileShadow(tile);
  const rgba = new Uint8Array(CANVAS * CANVAS * 4);
  for (let i = 0; i < CANVAS * CANVAS; i++) {
    // White lockup over the black tile, over the shadow. The lockup lies wholly inside the
    // tile, and the shadow is black, so only the lockup lightens a pixel.
    const white = lockup[i];
    let alpha = white + tile[i] * (1 - white);
    alpha += under[i] * (1 - alpha);
    const o = i * 4;
    const level = alpha > 0 ? Math.round((255 * white) / alpha) : 0;
    rgba[o] = level;
    rgba[o + 1] = level;
    rgba[o + 2] = level;
    rgba[o + 3] = Math.round(255 * alpha);
  }
  return { width: CANVAS, height: CANVAS, rgba };
}

/** Every file this script writes, relative to the repo root, with its pixel size. */
export function targets(read = (relative) => readFileSync(path.join(ROOT, relative))) {
  const contents = JSON.parse(read(`${ICON_SET}/Contents.json`).toString('utf8'));
  const slots = contents.images.map((image) => {
    if (image.idiom !== 'mac' || !image.filename) throw new Error(`${ICON_SET}: unexpected slot ${JSON.stringify(image)}`);
    const points = Number(image.size.split('x')[0]);
    const scale = Number(image.scale.replace('x', ''));
    return { file: `${ICON_SET}/${image.filename}`, size: points * scale };
  });
  return [...slots, { file: WINDOW_ICON, size: WINDOW_ICON_SIZE }];
}

/** One level of blue on every visible pixel, so no file is all grey (see the header). */
export function keepRgb({ width, height, rgba }) {
  const out = Uint8Array.from(rgba);
  for (let i = 0; i < out.length; i += 4) {
    if (out[i + 3] > 0 && out[i + 2] < 255) out[i + 2] += 1;
  }
  return { width, height, rgba: out };
}

/** PNG bytes for every target. */
export function render(read) {
  const full = appIcon(read);
  const small = appIcon(read, { share: SMALL_SHARE });
  return targets(read).map(({ file, size }) => ({
    file,
    size,
    bytes: encodePng(keepRgb(reduce(size <= SMALL ? small : full, size))),
  }));
}

function main() {
  const check = process.argv.includes('--check');
  const stale = [];
  for (const { file, bytes } of render()) {
    const full = path.join(ROOT, file);
    let current = false;
    if (existsSync(full)) {
      try { current = samePng(readFileSync(full), bytes); } catch { current = false; }
    }
    if (current) continue;
    stale.push(file);
    if (!check) writeFileSync(full, bytes);
  }
  if (check) {
    if (stale.length) {
      console.error(`out of date: ${stale.join(', ')}\nrun node scripts/generate-safari-app-icons.mjs`);
      process.exit(1);
    }
    console.log('Safari app icons are up to date');
  } else {
    console.log(stale.length ? `wrote ${stale.join(', ')}` : 'Safari app icons were already up to date');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main();
