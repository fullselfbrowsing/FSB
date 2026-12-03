/**
 * Safari toolbar icons: extension/assets/safari-toolbar-<size>.png, and the rim
 * utils/action-icon.js draws on every animated frame on Safari.
 *
 * Safari decides whether to tint a toolbar icon with -[NSImage
 * safari_isGrayscale] (SafariShared). Calling it on synthetic images gives the
 * rule: a pixel is coloured when its premultiplied channel spread (max minus
 * min of R, G, B) is at least 25/255, and the icon keeps its own colours only
 * when at least 3% of its visible pixels are coloured. Anything else is tinted
 * gray or accent blue. FSB's icon is black and white, so on Safari the toolbar
 * shows Chrome's own rounded icon, its black tile and white lettering exactly,
 * with a rim: the tile's outermost CSS pixel moves 16% of the way to FSB
 * orange (#291600 on the black tile). This locks what that depends on:
 *   1. each file is exactly what scripts/generate-safari-toolbar-icons.mjs
 *      makes of Chrome's artwork: every pixel off the rim is Chrome's own, the
 *      rim is washed, the corners are Chrome's (the source's own alpha at the
 *      hand-drawn 16 and 48), and it is in colour by a wide margin;
 *   2. the script and action-icon.js draw the same rim, in the same ring as
 *      the white tile's hairline, and Safari otherwise draws Chrome's tiles;
 *   3. every frame the toolbar can show stays in colour: both tiles, at full
 *      strength and at the breathe's dimmest mark, while the same frames
 *      without the rim would be tinted;
 *   4. on macOS, Safari's own classifier agrees on the files and on those
 *      frames, and still calls the original tile grayscale (so it is the check
 *      we think it is);
 *   5. transformManifest() points action.default_icon at exactly these files
 *      and leaves the extension icon (`icons`) on the original tile.
 *
 * Regenerate with node scripts/generate-safari-toolbar-icons.mjs.
 *
 * Run: node tests/safari-toolbar-icons.test.js
 */

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..');
const ASSETS = path.join(ROOT, 'extension', 'assets');
const RIM_ON_BLACK = [41, 22, 0];     // #000000 moved 16% of the way to #ff8c00
const MIN_SHARE = 0.12;               // the rim is 17 to 21% of each icon; Safari needs 3%

let passed = 0;
let failed = 0;
function passAssert(cond, msg) {
  if (cond) { passed++; console.log('  PASS:', msg); }
  else { failed++; console.error('  FAIL:', msg); }
}

const spread = (r, g, b) => Math.max(r, g, b) - Math.min(r, g, b);

// The share of visible pixels Safari counts as coloured. It needs 0.03.
function colouredShare({ rgba }) {
  let visible = 0;
  let coloured = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    const a = rgba[i + 3] / 255;
    if (a <= 0) continue;
    visible++;
    if (spread(rgba[i], rgba[i + 1], rgba[i + 2]) * a >= 25) coloured++;
  }
  return visible ? coloured / visible : 0;
}

// Safari's own classifier, through JXA: true when Safari would tint the file.
// Null when it cannot run here (not macOS, or a Safari without the method).
const SAFARI_CHECK = `
ObjC.import('AppKit');
function run(argv) {
  ['SafariCore', 'SafariFoundation', 'SafariShared', 'SafariSharedUI'].forEach(function (name) {
    var bundle = $.NSBundle.bundleWithPath('/System/Library/PrivateFrameworks/' + name + '.framework');
    if (bundle && !bundle.isNil()) bundle.load;
  });
  if (!$.NSImage.instancesRespondToSelector($.NSSelectorFromString('safari_isGrayscale'))) return 'null';
  var out = {};
  argv.forEach(function (file) {
    var img = $.NSImage.alloc.initWithContentsOfFile(file);
    out[file] = img.isNil() ? null : img.safari_isGrayscale;
  });
  return JSON.stringify(out);
}`;

function safariIsGrayscale(files) {
  if (process.platform !== 'darwin') return null;
  const res = spawnSync('osascript', ['-l', 'JavaScript', '-e', SAFARI_CHECK, ...files], { encoding: 'utf8', timeout: 60000 });
  if (res.status !== 0) return null;
  try { return JSON.parse(res.stdout.trim()); } catch (_e) { return null; }
}

(async function run() {
  const importScript = (name) => import(pathToFileURL(path.join(ROOT, 'scripts', name)).href);
  const { transformManifest, SAFARI_TOOLBAR_ICON_SIZES } = await importScript('build-safari.mjs');
  const { decodePng, encodePng, samePng } = await importScript('build-icon-corners.mjs');
  const generator = await importScript('generate-safari-toolbar-icons.mjs');
  const iconSrc = fs.readFileSync(path.join(ROOT, 'extension', 'utils', 'action-icon.js'), 'utf8');
  const files = SAFARI_TOOLBAR_ICON_SIZES.map((size) => path.join(ASSETS, `safari-toolbar-${size}.png`));
  const ringFor = (size) => generator.ringMask(size, generator.radiusFor(size), generator.rimWidth(size));

  console.log('\n=== 1. each toolbar icon is Chrome\'s tile with the rim ===');
  for (const size of SAFARI_TOOLBAR_ICON_SIZES) {
    const file = path.join(ASSETS, `safari-toolbar-${size}.png`);
    passAssert(fs.existsSync(file), `safari-toolbar-${size}.png exists`);
    if (!fs.existsSync(file)) continue;
    const bytes = fs.readFileSync(file);
    passAssert(samePng(bytes, generator.toolbarIcon(size)),
      `${size}: is what generate-safari-toolbar-icons.mjs makes of ${path.basename(generator.sourceFor(size))}`);
    const image = decodePng(bytes);
    const chrome = generator.reduce(decodePng(fs.readFileSync(path.join(ROOT, generator.sourceFor(size)))), size);
    const ring = ringFor(size);
    const px = (rgba, p) => Array.from(rgba.subarray(p * 4, p * 4 + 4));
    passAssert(image.width === size && image.height === size, `${size}: is ${size}x${size}`);
    passAssert([0, size - 1, size * (size - 1), size * size - 1].every((p) => image.rgba[p * 4 + 3] === 0),
      `${size}: its corners are cut, as Chrome's are`);
    let offRimIsChrome = true;
    let rimWashed = true;
    let fullRim = 0;
    for (let p = 0; p < size * size; p++) {
      const got = px(image.rgba, p);
      const src = px(chrome.rgba, p);
      if (ring[p] === 0) {
        offRimIsChrome = offRimIsChrome && got.every((v, c) => v === src[c]);
      } else if (ring[p] === 255) {
        fullRim++;
        rimWashed = rimWashed && got[3] === src[3] && [0, 1, 2].every((c) => got[c] === generator.washChannel(src[c], c));
      }
    }
    passAssert(offRimIsChrome, `${size}: every pixel off the rim is Chrome's own, so the tile and lettering are pure black and white`);
    passAssert(fullRim > 0 && rimWashed, `${size}: the rim (${generator.rimWidth(size)} px) is Chrome's tile moved 16% to #ff8c00, alpha kept`);
    const edge = px(image.rgba, Math.floor(size / 2));   // the middle of the top edge
    passAssert(edge.slice(0, 3).every((v, c) => v === RIM_ON_BLACK[c]) && edge[3] === 255,
      `${size}: on the black tile the rim reads #291600`);
    const share = colouredShare(image);
    passAssert(share >= MIN_SHARE, `${size}: ${(share * 100).toFixed(1)}% of pixels coloured (Safari needs 3%)`);
    if (generator.DRAWN[size]) {
      const source = decodePng(fs.readFileSync(path.join(ROOT, generator.DRAWN[size])));
      let sameAlpha = true;
      for (let i = 3; i < source.rgba.length; i += 4) sameAlpha = sameAlpha && source.rgba[i] === image.rgba[i];
      passAssert(sameAlpha, `${size}: the alpha is ${path.basename(generator.DRAWN[size])}'s own, so the corners are pixel-for-pixel Chrome's`);
    }
  }
  passAssert(spread(...RIM_ON_BLACK) >= 25 * 1.5, `the rim's spread of ${spread(...RIM_ON_BLACK)} clears Safari's 25 by half again`);

  console.log('\n=== 2. one rim, in the hairline\'s ring, over Chrome\'s own tiles ===');
  const rimDecl = /var TOOLBAR_RIM = tintedToolbar \? 'rgba\((\d+), (\d+), (\d+), ([\d.]+)\)' : null;/.exec(iconSrc);
  passAssert(!!rimDecl, 'action-icon.js declares TOOLBAR_RIM for Safari only');
  passAssert(!!rimDecl && [1, 2, 3].every((i) => Number(rimDecl[i]) === generator.ORANGE[i - 1]) && Number(rimDecl[4]) === generator.WASH,
    `the script washes the rim by the same amount (${generator.WASH} of #ff8c00)`);
  const ratio = Number((/var EDGE_W_RATIO = ([\d.]+);/.exec(iconSrc) || [])[1]);
  const floor = Number((/var EDGE_W_MIN = (\d+);/.exec(iconSrc) || [])[1]);
  passAssert(SAFARI_TOOLBAR_ICON_SIZES.concat([16, 32]).every((s) => generator.rimWidth(s) === Math.max(floor, Math.round(ratio * s))),
    'the script\'s rim is as wide as action-icon.js draws its edge, one CSS pixel');
  const edgeBody = (/function drawTileEdge\(ctx, size, look\) \{([\s\S]*?)\n  \}\n/.exec(iconSrc) || [])[1] || '';
  passAssert(/\[look\.edge, TOOLBAR_RIM\]/.test(edgeBody) && /tilePath\(ctx, size, width \/ 2\)/.test(edgeBody),
    'drawTileEdge strokes the rim along the hairline\'s path, after the hairline');
  const renderFrameBody = (/function renderFrame\(bitmaps, spec, look\) \{([\s\S]*?)\n  \}\n/.exec(iconSrc) || [])[1] || '';
  passAssert(!/fillRect/.test(renderFrameBody) && !/TOOLBAR_WASH/.test(iconSrc),
    'no frame is washed as a whole: the tile and lettering keep Chrome\'s black and white');
  passAssert(!/assets\/safari-toolbar/.test(iconSrc) && !/tintedToolbar\) return/.test(iconSrc),
    'the frames use no Safari artwork, and Safari takes FSB\'s theme as Chrome does');

  console.log('\n=== 3. every frame stays in colour ===');
  // A frame as renderFrame draws it, in plain pixels: the plate as a full
  // square, the mark over it at `markAlpha`, the white tile's hairline, the
  // rim, then the corner cut.
  const markMin = Number((/var BREATHE_MIN_ALPHA = ([\d.]+);/.exec(iconSrc) || [])[1]);
  passAssert(markMin > 0 && markMin < 1, `the breathe's dimmest mark is ${markMin}`);
  const hairline = Number((/edge: 'rgba\(0, 0, 0, ([\d.]+)\)'/.exec(iconSrc) || [])[1]);
  passAssert(hairline > 0 && hairline < 1, `the white tile's hairline is ${hairline} black`);
  const tiles = {
    dark: { plate: 0, edge: 0, art: { 16: 'icon16.png', 32: 'icon128.png' } },
    light: { plate: 255, edge: hairline, art: { 16: 'icon16_light.png', 32: 'icon128_light.png' } }
  };
  function frame(tile, size, markAlpha, withRim) {
    const art = generator.reduce(decodePng(fs.readFileSync(path.join(ASSETS, tiles[tile].art[size]))), size);
    const ring = ringFor(size);
    const plate = tiles[tile].plate;
    const rgba = new Uint8Array(art.rgba.length);
    for (let p = 0; p < size * size; p++) {
      const cover = ring[p] / 255;
      for (let c = 0; c < 3; c++) {
        let v = plate + (art.rgba[p * 4 + c] - plate) * markAlpha;
        v -= v * tiles[tile].edge * cover;
        rgba[p * 4 + c] = withRim ? generator.washChannel(v, c, generator.WASH * cover) : Math.round(v);
      }
      rgba[p * 4 + 3] = art.rgba[p * 4 + 3];
    }
    return { width: size, height: size, rgba };
  }
  const frames = [];
  for (const tile of Object.keys(tiles)) {
    for (const size of [16, 32]) {
      for (const markAlpha of [1, markMin]) {
        const label = `${tile} ${size}px, mark at ${markAlpha}`;
        const on = frame(tile, size, markAlpha, true);
        const off = frame(tile, size, markAlpha, false);
        passAssert(colouredShare(on) >= MIN_SHARE, `${label}: ${(colouredShare(on) * 100).toFixed(1)}% coloured with the rim`);
        passAssert(colouredShare(off) < 0.03, `${label}: without it, ${(colouredShare(off) * 100).toFixed(1)}%, so Safari would tint it`);
        frames.push({ label, on, off });
      }
    }
  }

  console.log('\n=== 4. Safari\'s own classifier agrees ===');
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'fsb-safari-icons-'));
  const frameFiles = frames.map((f, i) => {
    const on = path.join(scratch, `frame-${i}-rim.png`);
    const off = path.join(scratch, `frame-${i}-plain.png`);
    fs.writeFileSync(on, encodePng(f.on));
    fs.writeFileSync(off, encodePng(f.off));
    return { label: f.label, on, off };
  });
  const originals = ['icon16.png', 'icon48.png', 'icon128.png'].map((f) => path.join(ASSETS, f));
  const verdicts = safariIsGrayscale(files.concat(originals, frameFiles.flatMap((f) => [f.on, f.off])));
  fs.rmSync(scratch, { recursive: true, force: true });
  if (!verdicts) {
    console.log('  SKIP: -[NSImage safari_isGrayscale] is not available here (needs macOS with Safari)');
  } else {
    for (const file of files) passAssert(verdicts[file] === false, `${path.basename(file)}: Safari keeps its colours`);
    for (const file of originals) passAssert(verdicts[file] === true, `${path.basename(file)}: Safari still calls the original tile grayscale`);
    for (const f of frameFiles) {
      passAssert(verdicts[f.on] === false && verdicts[f.off] === true,
        `${f.label}: Safari keeps the frame's colours with the rim and would tint it without`);
    }
  }

  console.log('\n=== 5. the Safari manifest uses them for the toolbar only ===');
  const src = JSON.parse(fs.readFileSync(path.join(ROOT, 'extension', 'manifest.json'), 'utf8'));
  const out = transformManifest(src);
  const expected = Object.fromEntries(SAFARI_TOOLBAR_ICON_SIZES.map((s) => [String(s), `assets/safari-toolbar-${s}.png`]));
  passAssert(JSON.stringify(out.action.default_icon) === JSON.stringify(expected),
    'action.default_icon is the safari-toolbar set');
  passAssert(['16', '19', '32', '38'].every((s) => out.action.default_icon[s]), 'including the 19 and 38 Safari asks for');
  passAssert(JSON.stringify(out.icons) === JSON.stringify(src.icons), 'icons keep the original tile for Safari Settings');
  passAssert(JSON.stringify(src.action.default_icon).indexOf('safari-toolbar') === -1,
    'the Chrome manifest still uses the original tile');

  console.log('\n---');
  console.log('passed:', passed, 'failed:', failed);
  if (failed > 0) process.exit(1);
})().catch((err) => {
  console.error('TEST HARNESS ERROR:', err);
  process.exit(1);
});
