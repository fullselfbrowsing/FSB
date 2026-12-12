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
 *      the white tile's hairline, and Safari otherwise draws Chrome's tiles,
 *      plus the black tile's lifted twin (every channel raised to #1a1a1a);
 *   3. every frame the toolbar can show stays in colour: all three tiles, at
 *      full strength and at the breathe's dimmest mark, while the same frames
 *      without the rim would be tinted;
 *   4. on a tab FSB cannot act on, Safari greys the icon out and draws its
 *      letters back only above an average luminance of 0.1: the black tile is
 *      under it (a plain square there), and the lifted and white tiles are over
 *      it, by a plain-JS port of safari_computeAverageLuminance;
 *   5. on macOS, Safari's own classifier and luminance agree on the files and
 *      on those frames, and the classifier still calls the original tile
 *      grayscale (so they are the checks we think they are);
 *   6. transformManifest() points action.default_icon at exactly these files
 *      and points the Settings icon (`icons`) at rimmed 16/48/128 assets;
 *   7. the Mac app's icon (AppIcon.appiconset, and the Icon.png its window
 *      shows) is exactly what scripts/generate-safari-app-icons.mjs makes of
 *      the dark logo: Apple's tile shape with transparent corners, the lockup
 *      without its version tag, and RGB by one invisible level of blue, because
 *      macOS 26 puts an icon Xcode stores as monochrome on a grey tile.
 *
 * Regenerate with node scripts/generate-safari-toolbar-icons.mjs and
 * node scripts/generate-safari-app-icons.mjs.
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

// Safari's own average luminance, -[NSImage safari_computeAverageLuminance]
// (SafariSharedUI), which decides whether a greyed-out icon keeps its letters.
// Null when it cannot run here.
const SAFARI_LUMINANCE = `
ObjC.import('AppKit');
function run(argv) {
  ['SafariCore', 'SafariFoundation', 'SafariShared', 'SafariSharedUI'].forEach(function (name) {
    var bundle = $.NSBundle.bundleWithPath('/System/Library/PrivateFrameworks/' + name + '.framework');
    if (bundle && !bundle.isNil()) bundle.load;
  });
  if (!$.NSImage.instancesRespondToSelector($.NSSelectorFromString('safari_computeAverageLuminance'))) return 'null';
  var out = {};
  argv.forEach(function (file) {
    var img = $.NSImage.alloc.initWithContentsOfFile(file);
    out[file] = img.isNil() ? null : img.safari_computeAverageLuminance;
  });
  return JSON.stringify(out);
}`;

function safariLuminance(files) {
  if (process.platform !== 'darwin') return null;
  const res = spawnSync('osascript', ['-l', 'JavaScript', '-e', SAFARI_LUMINANCE, ...files], { encoding: 'utf8', timeout: 60000 });
  if (res.status !== 0) return null;
  try { return JSON.parse(res.stdout.trim()); } catch (_e) { return null; }
}

// Safari draws a greyed-out icon's letters back only above this average
// luminance (ExtensionIconTintedImageRep). LUMA_MARGIN keeps every frame
// clear of it, and bounds how far the port may sit from Safari's own value.
const LUMA_CUTOFF = 0.1;
const LUMA_MARGIN = 0.01;

// The port of safari_computeAverageLuminance: Safari draws the icon into a 4x4
// premultiplied bitmap and averages Rec.709 luma over its 16 pixels. Averaging
// each 4x4 cell and then the cells is the mean over every pixel, so the port
// takes that mean. On the shipped icons it lands within 0.0012 of Safari.
function luminance({ rgba }) {
  let sum = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    sum += (0.2126 * rgba[i] + 0.7152 * rgba[i + 1] + 0.0722 * rgba[i + 2]) * (rgba[i + 3] / 255);
  }
  return sum / ((rgba.length / 4) * 255);
}

(async function run() {
  const importScript = (name) => import(pathToFileURL(path.join(ROOT, 'scripts', name)).href);
  const { transformManifest, SAFARI_TOOLBAR_ICON_SIZES, SAFARI_SETTINGS_ICON_SIZES, SAFARI_ICON_SIZES } = await importScript('build-safari.mjs');
  const { decodePng, encodePng, samePng } = await importScript('build-icon-corners.mjs');
  const generator = await importScript('generate-safari-toolbar-icons.mjs');
  const iconSrc = fs.readFileSync(path.join(ROOT, 'extension', 'utils', 'action-icon.js'), 'utf8');
  const files = SAFARI_ICON_SIZES.map((size) => path.join(ASSETS, `safari-toolbar-${size}.png`));
  const ringFor = (size) => generator.ringMask(size, generator.radiusFor(size), generator.rimWidth(size));

  console.log('\n=== 1. each toolbar icon is Chrome\'s tile with the rim ===');
  for (const size of SAFARI_ICON_SIZES) {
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
    'renderFrame washes no frame as a whole: off the rim, the black and white tiles keep Chrome\'s black and white');
  passAssert(!/assets\/safari-toolbar/.test(iconSrc) && !/tintedToolbar\) return/.test(iconSrc),
    'the frames use no Safari artwork, and Safari takes FSB\'s theme as Chrome does');
  const floorDecl = /var LIFT_FLOOR = '#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})';/.exec(iconSrc);
  const LIFT = floorDecl ? parseInt(floorDecl[1], 16) : NaN;
  passAssert(!!floorDecl && floorDecl[1] === floorDecl[2] && floorDecl[2] === floorDecl[3] && LIFT === 26,
    `the lifted tile raises every channel to a neutral #1a1a1a (${LIFT})`);
  const tilesSrc = (/var TILES = \{([\s\S]*?)\n  \};/.exec(iconSrc) || [])[1] || '';
  const tileLine = (name) => (new RegExp('^\\s{4}' + name + ': \\{(.*)\\},?$', 'm').exec(tilesSrc) || [])[1] || '';
  passAssert(/art: 'dark'/.test(tileLine('lifted')) && /floor: LIFT_FLOOR/.test(tileLine('lifted')),
    'the lifted tile draws the black tile\'s artwork and carries the floor');
  passAssert(/art: 'dark'/.test(tileLine('dark')) && /art: 'light'/.test(tileLine('light'))
    && !/floor/.test(tileLine('dark')) && !/floor/.test(tileLine('light')),
    'the black and white tiles draw their own artwork and have no floor');
  passAssert(/drawGlyph\(ctx, size, bitmaps\[size\], spec, look\);\s*drawTileFloor\(ctx, size, look\);\s*drawTileEdge\(ctx, size, look\);/.test(renderFrameBody),
    'renderFrame floors the lifted tile right after the mark, before the hairline and the rim');
  const floorBody = (/function drawTileFloor\(ctx, size, look\) \{([\s\S]*?)\n  \}\n/.exec(iconSrc) || [])[1] || '';
  passAssert(/^\s*if \(!look\.floor\) return;/.test(floorBody) && /'lighten'/.test(floorBody)
    && /fillRect\(0, 0, size, size\)/.test(floorBody),
    'drawTileFloor leaves a tile without a floor alone and lightens the lifted tile to it');

  console.log('\n=== 3. every frame stays in colour ===');
  // A frame as renderFrame draws it, in plain pixels: the plate as a full
  // square, the mark over it at `markAlpha`, the lifted tile's floor, the white
  // tile's hairline, the rim, then the corner cut.
  const markMin = Number((/var BREATHE_MIN_ALPHA = ([\d.]+);/.exec(iconSrc) || [])[1]);
  passAssert(markMin > 0 && markMin < 1, `the breathe's dimmest mark is ${markMin}`);
  const hairline = Number((/edge: 'rgba\(0, 0, 0, ([\d.]+)\)'/.exec(iconSrc) || [])[1]);
  passAssert(hairline > 0 && hairline < 1, `the white tile's hairline is ${hairline} black`);
  const tiles = {
    dark: { plate: 0, edge: 0, floor: 0, art: { 16: 'icon16.png', 32: 'icon128.png' } },
    light: { plate: 255, edge: hairline, floor: 0, art: { 16: 'icon16_light.png', 32: 'icon128_light.png' } },
    // The black tile, every channel raised to LIFT_FLOOR after the mark.
    lifted: { plate: 0, edge: 0, floor: LIFT, art: { 16: 'icon16.png', 32: 'icon128.png' } }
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
        v = Math.max(v, tiles[tile].floor);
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
        frames.push({ label, tile, on, off });
      }
    }
  }

  console.log('\n=== 4. greyed out, the lifted and white tiles keep their letters ===');
  // Safari greys the icon out on a tab FSB cannot act on. The black tile sits
  // under the cutoff, which is why the worker swaps in its lifted twin there.
  const clearsCutoff = (tile, value) => (tile === 'dark'
    ? value <= LUMA_CUTOFF - LUMA_MARGIN
    : value >= LUMA_CUTOFF + LUMA_MARGIN);
  for (const f of frames) {
    const value = luminance(f.on);
    passAssert(clearsCutoff(f.tile, value), f.tile === 'dark'
      ? `${f.label}: luminance ${value.toFixed(3)}, under Safari's ${LUMA_CUTOFF}, so greyed out it is a plain square`
      : `${f.label}: luminance ${value.toFixed(3)}, over Safari's ${LUMA_CUTOFF}, so greyed out it keeps its letters`);
  }

  console.log('\n=== 5. Safari\'s own classifier and luminance agree ===');
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'fsb-safari-icons-'));
  const frameFiles = frames.map((f, i) => {
    const on = path.join(scratch, `frame-${i}-rim.png`);
    const off = path.join(scratch, `frame-${i}-plain.png`);
    fs.writeFileSync(on, encodePng(f.on));
    fs.writeFileSync(off, encodePng(f.off));
    return { label: f.label, tile: f.tile, image: f.on, on, off };
  });
  const originals = ['icon16.png', 'icon48.png', 'icon128.png'].map((f) => path.join(ASSETS, f));
  const verdicts = safariIsGrayscale(files.concat(originals, frameFiles.flatMap((f) => [f.on, f.off])));
  const lumas = safariLuminance(frameFiles.map((f) => f.on));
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
  if (!lumas) {
    console.log('  SKIP: -[NSImage safari_computeAverageLuminance] is not available here (needs macOS with Safari)');
  } else {
    for (const f of frameFiles) {
      const value = lumas[f.on];
      const port = luminance(f.image);
      passAssert(typeof value === 'number' && clearsCutoff(f.tile, value) && Math.abs(value - port) <= LUMA_MARGIN,
        `${f.label}: Safari measures ${typeof value === 'number' ? value.toFixed(3) : value}, on the same side of ${LUMA_CUTOFF} as the port's ${port.toFixed(3)}`);
    }
  }

  console.log('\n=== 6. the Safari manifest uses them for the toolbar only ===');
  const src = JSON.parse(fs.readFileSync(path.join(ROOT, 'extension', 'manifest.json'), 'utf8'));
  const out = transformManifest(src);
  const expected = Object.fromEntries(SAFARI_TOOLBAR_ICON_SIZES.map((s) => [String(s), `assets/safari-toolbar-${s}.png`]));
  passAssert(JSON.stringify(out.action.default_icon) === JSON.stringify(expected),
    'action.default_icon is the safari-toolbar set');
  passAssert(['16', '19', '32', '38'].every((s) => out.action.default_icon[s]), 'including the 19 and 38 Safari asks for');
  // Regression: Settings tints the original grayscale tile into a solid square.
  const settingsIcons = Object.fromEntries(SAFARI_SETTINGS_ICON_SIZES.map((s) => [String(s), `assets/safari-toolbar-${s}.png`]));
  passAssert(JSON.stringify(out.icons) === JSON.stringify(settingsIcons), 'Settings uses the rimmed 16/48/128 icons');
  passAssert(JSON.stringify(src.icons).indexOf('safari-toolbar') === -1,
    'the Chrome settings icons retain the original tile');
  passAssert(JSON.stringify(src.action.default_icon).indexOf('safari-toolbar') === -1,
    'the Chrome manifest still uses the original tile');

  console.log('\n=== 7. the Mac app icon is the logo on Apple\'s tile, without the version tag ===');
  const appIcons = await importScript('generate-safari-app-icons.mjs');
  const appTargets = appIcons.render();
  const contents = JSON.parse(fs.readFileSync(path.join(ROOT, appIcons.ICON_SET, 'Contents.json'), 'utf8'));
  passAssert(appTargets.length === contents.images.length + 1 && contents.images.length === 10,
    `the ten slots of a macOS icon set plus the window's Icon.png (${appTargets.length} files)`);
  for (const { file, size, bytes } of appTargets) {
    const name = path.relative(path.join(ROOT, 'safari', 'FSB', 'FSB'), path.join(ROOT, file));
    const full = path.join(ROOT, file);
    passAssert(fs.existsSync(full) && samePng(fs.readFileSync(full), bytes),
      `${name}: is what generate-safari-app-icons.mjs makes`);
    if (!fs.existsSync(full)) continue;
    const image = decodePng(fs.readFileSync(full));
    const at = (x, y) => image.rgba.slice((y * size + x) * 4, (y * size + x) * 4 + 4);
    const middle = Math.floor(size / 2);
    passAssert(image.width === size && image.height === size, `${name}: is ${size}x${size}`);
    passAssert([at(0, 0), at(size - 1, 0), at(0, size - 1), at(size - 1, size - 1)].every((p) => p[3] === 0),
      `${name}: the canvas corners are transparent, outside the tile`);
    // The tile spans 824 of 1024: opaque just inside its edge on the middle row.
    const inside = Math.ceil((appIcons.MARGIN / appIcons.CANVAS) * size) + Math.ceil(size / 64);
    passAssert(at(inside, middle)[3] === 255 && at(size - 1 - inside, middle)[3] === 255,
      `${name}: opaque across the tile`);
    let maxSpread = 0;
    for (let i = 0; i < image.rgba.length; i += 4) {
      maxSpread = Math.max(maxSpread, spread(image.rgba[i], image.rgba[i + 1], image.rgba[i + 2]));
    }
    passAssert(maxSpread === 1, `${name}: RGB by exactly one level of blue (largest channel spread ${maxSpread})`);
  }
  // The version tag sat under the lockup in the logo. In the 1024 px icon, light pixels form
  // one band of rows: the lockup, centred, with nothing under it.
  const big = decodePng(fs.readFileSync(path.join(ROOT, appIcons.ICON_SET, 'mac-icon-512@2x.png')));
  const lightRows = [];
  for (let y = 0; y < big.height; y++) {
    let light = false;
    for (let x = 0; x < big.width && !light; x++) {
      const i = (y * big.width + x) * 4;
      light = big.rgba[i + 3] === 255 && big.rgba[i] > 64;
    }
    if (light) lightRows.push(y);
  }
  const contiguous = lightRows.every((y, i) => i === 0 || y === lightRows[i - 1] + 1);
  const bandMiddle = (lightRows[0] + lightRows[lightRows.length - 1] + 1) / 2;
  passAssert(lightRows.length > 0 && contiguous,
    `one band of light rows (${lightRows[0]}-${lightRows[lightRows.length - 1]}): the lockup and no version tag`);
  passAssert(Math.abs(bandMiddle - big.height / 2) <= 2, `the lockup is centred on the tile (middle row ${bandMiddle})`);

  console.log('\n---');
  console.log('passed:', passed, 'failed:', failed);
  if (failed > 0) process.exit(1);
})().catch((err) => {
  console.error('TEST HARNESS ERROR:', err);
  process.exit(1);
});
