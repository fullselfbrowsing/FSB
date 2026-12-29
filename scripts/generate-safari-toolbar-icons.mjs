#!/usr/bin/env node
/**
 * Writes the Safari toolbar and Extensions settings icons, extension/assets/safari-toolbar-<size>.png.
 *
 *   node scripts/generate-safari-toolbar-icons.mjs          rewrite whatever differs
 *   node scripts/generate-safari-toolbar-icons.mjs --check  exit 1 if anything would change
 *
 * Safari decides whether to tint a toolbar icon with -[NSImage safari_isGrayscale]
 * (SafariShared). Probing that method directly gives the rule: a pixel counts as coloured
 * when its premultiplied channel spread (max minus min of R, G, B) is at least 25/255, and
 * the icon keeps its own colours only when at least 3% of its visible pixels are coloured.
 * Anything else is tinted: Safari keeps only the alpha and paints it gray, or the accent
 * colour while the extension is active on the page. FSB's icon is black and white, so as
 * drawn it would be tinted into a solid gray tile.
 *
 * So on Safari the toolbar shows Chrome's own icon, rounded corners, black tile and white
 * lettering included, with a rim: the tile's outermost CSS pixel (rimWidth), the ring
 * Chrome's white tile draws its hairline in, moves WASH (16%) of the way to FSB orange.
 * On the black tile the rim reads #291600, and each of its pixels has a spread of about
 * 41. The rim is about a fifth of the icon, where Safari needs 3%. Probed on real files,
 * Safari accepts a 10% mix (spread 25) and tints anything weaker; 16% stays clear of the
 * cutoff on a wide-gamut display too, where the same colour measures about 14% less.
 * utils/action-icon.js draws the same rim (TOOLBAR_RIM) on every animated frame, on either
 * of FSB's tiles, so the static icon and the frames match.
 *
 * Sizes: 16/32 and 19/38 (the toolbar's 1x and 2x, depending on the macOS version), plus 48
 * and 64, plus 128 for Extensions settings (SAFARI_ICON_SIZES in scripts/build-safari.mjs). 16 and 48 come from
 * icon16.png and icon48.png, which were drawn for those sizes; the rest are reduced from
 * icon128.png by area averaging in premultiplied alpha, so the rounded corners scale with
 * the artwork. Run scripts/build-icon-corners.mjs first when the artwork changes.
 *
 * No dependencies: PNG decoding and encoding come from scripts/build-icon-corners.mjs.
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { RADIUS_128, decodePng, encodePng, samePng } from './build-icon-corners.mjs';
import { SAFARI_ICON_SIZES } from './build-safari.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const ORANGE = [255, 140, 0];  // FSB orange, #ff8c00
export const WASH = 0.16;             // action-icon.js TOOLBAR_RIM, rgba(255, 140, 0, 0.16)
// Sizes drawn for themselves; every other size is reduced from icon128.png.
export const DRAWN = { 16: 'extension/assets/icon16.png', 48: 'extension/assets/icon48.png' };
export const MASTER = 'extension/assets/icon128.png';

export const targetFor = (size) => `extension/assets/safari-toolbar-${size}.png`;
export const sourceFor = (size) => DRAWN[size] || MASTER;

// One CSS pixel at either density: action-icon.js draws its edge and rim
// max(EDGE_W_MIN, round(EDGE_W_RATIO * size)) wide, with EDGE_W_RATIO 1/16.
export const rimWidth = (size) => Math.max(1, Math.round(size / 16));
// The tile's corner radius at this size, as build-icon-corners.mjs cuts it.
export const radiusFor = (size) => (RADIUS_128 / 128) * size;

/** { width, height, rgba } -> the same picture at size x size, by area averaging. */
export function reduce({ width, height, rgba }, size) {
  if (width !== height) throw new Error(`icon is ${width}x${height}, not square`);
  if (width === size) return { width, height, rgba: Uint8Array.from(rgba) };
  if (size > width) throw new Error(`cannot enlarge a ${width}px icon to ${size}px`);
  const scale = width / size;
  const out = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const y0 = y * scale;
    const y1 = y0 + scale;
    for (let x = 0; x < size; x++) {
      const x0 = x * scale;
      const x1 = x0 + scale;
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let area = 0;
      for (let sy = Math.floor(y0); sy < Math.min(width, Math.ceil(y1)); sy++) {
        const wy = Math.min(y1, sy + 1) - Math.max(y0, sy);
        for (let sx = Math.floor(x0); sx < Math.min(width, Math.ceil(x1)); sx++) {
          const w = wy * (Math.min(x1, sx + 1) - Math.max(x0, sx));
          if (w <= 0) continue;
          const i = (sy * width + sx) * 4;
          const alpha = (rgba[i + 3] / 255) * w;
          r += rgba[i] * alpha;
          g += rgba[i + 1] * alpha;
          b += rgba[i + 2] * alpha;
          a += alpha;
          area += w;
        }
      }
      const o = (y * size + x) * 4;
      if (a > 0) {
        out[o] = Math.round(r / a);
        out[o + 1] = Math.round(g / a);
        out[o + 2] = Math.round(b / a);
      }
      out[o + 3] = Math.round((255 * a) / area);
    }
  }
  return { width: size, height: size, rgba: out };
}

// Whether a point lies inside the rounded square inset by `inset` on every side,
// whose corners have radius `radius`.
function insideRounded(px, py, size, inset, radius) {
  const lo = inset;
  const hi = size - inset;
  if (px < lo || px > hi || py < lo || py > hi) return false;
  const dx = Math.max(lo + radius - px, 0, px - (hi - radius));
  const dy = Math.max(lo + radius - py, 0, py - (hi - radius));
  return dx * dx + dy * dy <= radius * radius;
}

/**
 * How much of each pixel the rim covers, 0-255: the ring between the tile's rounded
 * edge and the same outline inset by `width`, whose corners shrink by `width` so the
 * ring keeps its width round them. It is what a canvas strokes for action-icon.js
 * tilePath(ctx, size, width / 2) with lineWidth `width`.
 */
export function ringMask(size, radius, width, samples = 16) {
  const mask = new Uint8Array(size * size);
  const inner = Math.max(0, radius - width);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let inRing = 0;
      for (let sy = 0; sy < samples; sy++) {
        const py = y + (sy + 0.5) / samples;
        for (let sx = 0; sx < samples; sx++) {
          const px = x + (sx + 0.5) / samples;
          if (insideRounded(px, py, size, 0, radius) && !insideRounded(px, py, size, width, inner)) inRing++;
        }
      }
      mask[y * size + x] = Math.round((255 * inRing) / (samples * samples));
    }
  }
  return mask;
}

/** One channel value moved `amount` of the way to FSB orange's. */
export const washChannel = (value, channel, amount = WASH) => Math.round(value + (ORANGE[channel] - value) * amount);

/** { width, height, rgba } -> the same picture with the rim; alpha untouched. */
export function rim({ width, height, rgba }) {
  if (width !== height) throw new Error(`icon is ${width}x${height}, not square`);
  const mask = ringMask(width, radiusFor(width), rimWidth(width));
  const out = Uint8Array.from(rgba);
  for (let p = 0; p < mask.length; p++) {
    if (!mask[p]) continue;
    const amount = (WASH * mask[p]) / 255;
    for (let c = 0; c < 3; c++) out[p * 4 + c] = washChannel(out[p * 4 + c], c, amount);
  }
  return { width, height, rgba: out };
}

/** The PNG bytes safari-toolbar-<size>.png must hold. */
export function toolbarIcon(size, read = (relative) => readFileSync(path.join(ROOT, relative))) {
  return encodePng(rim(reduce(decodePng(read(sourceFor(size))), size)));
}

function main() {
  const check = process.argv.includes('--check');
  const stale = [];
  for (const size of SAFARI_ICON_SIZES) {
    const relative = targetFor(size);
    const file = path.join(ROOT, relative);
    const bytes = toolbarIcon(size);
    let current = false;
    if (existsSync(file)) {
      try { current = samePng(readFileSync(file), bytes); } catch { current = false; }
    }
    if (current) continue;
    stale.push(relative);
    if (!check) writeFileSync(file, bytes);
  }
  if (check) {
    if (stale.length) {
      console.error(`out of date: ${stale.join(', ')}\nrun node scripts/generate-safari-toolbar-icons.mjs`);
      process.exit(1);
    }
    console.log('Safari toolbar icons are up to date');
  } else {
    console.log(stale.length ? `wrote ${stale.join(', ')}` : 'Safari toolbar icons were already up to date');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main();
