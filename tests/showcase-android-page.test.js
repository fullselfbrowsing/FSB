'use strict';

/**
 * The Android page's promises that no build step checks:
 *   - the QR code drawn on the page opens the download the button opens,
 *   - the letters that move inside that code leave it easy to read, and
 *   - a phone that opens Home starts on that page, once, and nothing else is sent there.
 */

const assert = require('node:assert/strict');
const { readFileSync, existsSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const angular = path.join(root, 'showcase', 'angular');
const release = JSON.parse(readFileSync(path.join(angular, 'src/app/core/android/android-release.json'), 'utf8'));
const index = readFileSync(path.join(angular, 'src/index.html'), 'utf8');

test('the release file names one version everywhere', () => {
  assert.match(release.version, /^\d+\.\d+\.\d+$/);
  assert.ok(release.url.startsWith('https://github.com/fullselfbrowsing/'), release.url);
  assert.ok(release.url.endsWith(`/android-v${release.version}/fsb-for-android-v${release.version}.apk`), release.url);
  assert.ok(release.notesUrl.endsWith(`/releases/tag/android-v${release.version}`), release.notesUrl);
});

// A QR code can be drawn with any of eight masks; all of them read the same.
const MASKS = [0, 1, 2, 3, 4, 5, 6, 7];

function drawing({ size, data }) {
  let d = '';
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (!data[y * size + x]) continue;
      let width = 1;
      while (x + width < size && data[y * size + x + width]) width += 1;
      d += `M${x} ${y}h${width}v1h-${width}z`;
      x += width;
    }
  }
  return d;
}

test('the QR code on the page opens the same file as the button', () => {
  const qrcode = require(path.join(root, 'mcp', 'node_modules', 'qrcode'));
  const address = [{ data: Buffer.from(release.url), mode: 'byte' }];
  const drawings = MASKS.map((maskPattern) => qrcode.create(address, { errorCorrectionLevel: release.qrLevel, maskPattern }).modules);
  assert.equal(release.qrSize, drawings[0].size);
  assert.ok(drawings.map(drawing).includes(release.qrPath),
    `qrPath does not encode ${release.url}. Set it in android-release.json to:\n${drawing(qrcode.create(address, { errorCorrectionLevel: release.qrLevel }).modules)}`);
});

/*
 * Enough of the QR standard to read a code back square by square, and to say which of
 * its bytes a patch of squares belongs to. It knows versions 1 to 10, up to 57 squares
 * a side, which is more address than the download needs.
 */
const QR = {
  levels: { 1: 'L', 0: 'M', 3: 'Q', 2: 'H' },
  // Per level, by version: the check bytes of one block, and the number of blocks.
  checkBytes: { L: [0, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18], M: [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26], Q: [0, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24], H: [0, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28] },
  blocks: { L: [0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4], M: [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5], Q: [0, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8], H: [0, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8] },
  alignment: [[], [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]],
  masks: [
    (x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
    (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
    (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
  ],
};

function qrLayout(version, level) {
  assert.ok(Number.isInteger(version) && version >= 1 && version < QR.alignment.length, `a QR code of version ${version} is outside what this test knows`);
  const size = 17 + 4 * version;
  // What each square is for. '' carries a bit; the rest are patterns a reader steers by.
  const kind = Array.from({ length: size }, () => new Array(size).fill(''));
  const mark = (x0, y0, width, height, name) => {
    for (let y = Math.max(0, y0); y < Math.min(size, y0 + height); y += 1) for (let x = Math.max(0, x0); x < Math.min(size, x0 + width); x += 1) kind[y][x] = name;
  };
  mark(6, 0, 1, size, 'timing');
  mark(0, 6, size, 1, 'timing');
  for (const cy of QR.alignment[version]) {
    for (const cx of QR.alignment[version]) {
      const inCorner = (cx === 6 && cy === 6) || (cx === 6 && cy === size - 7) || (cx === size - 7 && cy === 6);
      if (!inCorner) mark(cx - 2, cy - 2, 5, 5, 'alignment');
    }
  }
  // The three corner markers, with the squares beside them that name the level and the mask.
  mark(0, 0, 9, 9, 'corner');
  mark(size - 8, 0, 8, 9, 'corner');
  mark(0, size - 8, 9, 8, 'corner');
  if (version >= 7) {
    mark(size - 11, 0, 3, 6, 'version');
    mark(0, size - 11, 6, 3, 'version');
  }

  let squares = (16 * version + 128) * version + 64;
  if (version >= 2) {
    const patterns = Math.floor(version / 7) + 2;
    squares -= (25 * patterns - 10) * patterns - 55;
  }
  if (version >= 7) squares -= 36;
  const bytes = Math.floor(squares / 8);
  const blocks = QR.blocks[level][version];
  const check = QR.checkBytes[level][version];
  const short = blocks - (bytes % blocks);
  const message = Array.from({ length: blocks }, (_, block) => Math.floor(bytes / blocks) + (block >= short ? 1 : 0) - check);
  // The bytes are dealt to the blocks in turn: first the message, then the check bytes.
  const home = [];
  for (let at = 0; at < Math.max(...message); at += 1) for (let block = 0; block < blocks; block += 1) if (at < message[block]) home.push({ block, at });
  for (let at = 0; at < check; at += 1) for (let block = 0; block < blocks; block += 1) home.push({ block, at: -1 });
  // The bits run up and down columns two squares wide, from the right edge, around the patterns.
  const bitAt = Array.from({ length: size }, () => new Array(size).fill(-1));
  let bit = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step += 1) {
      for (let side = 0; side < 2; side += 1) {
        const x = right - side;
        const y = ((right + 1) & 2) === 0 ? size - 1 - step : step;
        if (!kind[y][x] && bit < bytes * 8) {
          bitAt[y][x] = bit;
          bit += 1;
        }
      }
    }
  }
  assert.equal(bit, bytes * 8, 'every bit has a square');
  // A block puts right half as many wrong bytes as it has check bytes.
  return { size, kind, bytes, blocks, repairs: Math.floor(check / 2), home, bitAt };
}

function readQr(d, size) {
  const dark = Array.from({ length: size }, () => new Array(size).fill(0));
  for (const [, x, y, width] of d.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) for (let i = 0; i < Number(width); i += 1) dark[Number(y)][Number(x) + i] = 1;
  // Fifteen squares beside the top left marker name the level and the mask.
  const places = [[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8], [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]];
  const format = places.reduce((bits, [x, y], i) => bits | (dark[y][x] << i), 0) ^ 0x5412;
  let rest = format >> 10;
  for (let i = 0; i < 10; i += 1) rest = (rest << 1) ^ ((rest >> 9) * 0x537);
  assert.equal(rest & 0x3ff, format & 0x3ff, 'the squares that name the level and the mask check out');
  const level = QR.levels[format >> 13];
  const mask = QR.masks[(format >> 10) & 7];
  const layout = qrLayout((size - 17) / 4, level);

  const bytes = new Array(layout.bytes).fill(0);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const bit = layout.bitAt[y][x];
      if (bit >= 0 && dark[y][x] !== (mask(x, y) ? 1 : 0)) bytes[bit >> 3] |= 0x80 >> (bit & 7);
    }
  }
  const message = Array.from({ length: layout.blocks }, () => []);
  bytes.forEach((byte, i) => {
    if (layout.home[i].at >= 0) message[layout.home[i].block][layout.home[i].at] = byte;
  });
  const stream = message.flat();
  let at = 0;
  const take = (count) => {
    let value = 0;
    for (let i = 0; i < count; i += 1, at += 1) value = (value << 1) | ((stream[at >> 3] >> (7 - (at & 7))) & 1);
    return value;
  };
  const mode = take(4);
  const length = take(size < 57 ? 8 : 16);
  return { level, mode, text: Buffer.from(Array.from({ length }, () => take(8))).toString('utf8'), layout };
}

test('the QR code, read back square by square, says the address', () => {
  const code = readQr(release.qrPath, release.qrSize);
  assert.equal(code.level, release.qrLevel);
  assert.equal(code.mode, 4, 'the address is written as bytes');
  assert.equal(code.text, release.url);
});

// The F, S, B letters of the loader on Home move in a window in the middle of the code.
// Whatever shows there, a reader may get every byte under the window wrong, so the window
// may spoil at most a third of the bytes each block can put right (decision 0078).
test('the letters inside the QR code leave it two thirds of what it can repair', () => {
  const sequence = JSON.parse(readFileSync(path.join(angular, 'src/app/components/pixel-loader/pixel-sequence.json'), 'utf8'));
  const { x, y, width, height, pixel } = release.qrMark;
  const { layout } = readQr(release.qrPath, release.qrSize);

  // The letter grid, one clear square around it, in the middle of the code.
  assert.equal(width, sequence.letters[0][0].length * pixel + 2);
  assert.equal(height, sequence.letters[0].length * pixel + 2);
  assert.ok(Math.abs(x + width / 2 - layout.size / 2) <= 0.5 && Math.abs(y + height / 2 - layout.size / 2) <= 0.5, 'the window is in the middle');

  const spoiled = Array.from({ length: layout.blocks }, () => new Set());
  const patterns = {};
  for (let row = y; row < y + height; row += 1) {
    for (let col = x; col < x + width; col += 1) {
      const kind = layout.kind[row][col];
      const bit = layout.bitAt[row][col];
      if (kind) patterns[kind] = (patterns[kind] ?? 0) + 1;
      else if (bit >= 0) spoiled[layout.home[bit >> 3].block].add(bit >> 3);
    }
  }
  // Error correction does not bring back the patterns a reader finds the code by. The
  // window may hide one of the small alignment patterns, the one in the middle, and no more.
  assert.deepEqual(Object.keys(patterns).filter((kind) => kind !== 'alignment'), []);
  assert.ok((patterns.alignment ?? 0) <= 25, `${patterns.alignment} squares of alignment patterns are under the window`);
  spoiled.forEach((bytes, block) => {
    assert.ok(bytes.size * 3 <= layout.repairs, `block ${block}: the window can spoil ${bytes.size} bytes, and the block puts right ${layout.repairs}`);
  });

  // The page draws that window, and no other.
  const html = readFileSync(path.join(angular, 'src/app/pages/android/android-page.component.html'), 'utf8');
  for (const side of ['x', 'y', 'width', 'height']) assert.ok(html.includes(`[attr.${side}]="release.qrMark.${side}"`), `the window's ${side}`);
});

const script = index.match(/<script>\s*(\(function phoneStartsOnAndroid\(\) \{[\s\S]*?\}\)\(\);)\s*<\/script>/)?.[1];
const PHONE = 'Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 Chrome/148.0.0.0 Mobile Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1';
const DESKTOP = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/148.0.0.0 Safari/537.36';

function open(url, { agent = PHONE, base = '/', width = 390, coarse = agent !== DESKTOP, store = new Map(), framed = false, storageFails = false } = {}) {
  const at = new URL(url, 'https://full-selfbrowsing.com');
  let sentTo = null;
  const storage = {
    getItem: (key) => { if (storageFails) throw new Error('refused'); return store.get(key) ?? null; },
    setItem: (key, value) => { if (storageFails) throw new Error('refused'); store.set(key, value); },
  };
  const window = {
    matchMedia: (query) => ({ matches: query === '(pointer: coarse)' ? coarse : width <= 639 }),
  };
  window.self = window;
  window.top = framed ? {} : window;
  vm.runInNewContext(script, {
    window,
    document: { querySelector: () => ({ getAttribute: () => base }) },
    location: { pathname: at.pathname, hash: at.hash, search: at.search, replace: (to) => { sentTo = to; } },
    navigator: { userAgent: agent },
    screen: { width, height: width * 2 },
    sessionStorage: storage,
  });
  return sentTo;
}

test('every phone that opens Home starts on the Android page, in its own language', () => {
  assert.ok(script, 'the script is in index.html');
  assert.equal(open('/'), '/android');
  assert.equal(open('/', { agent: IPHONE }), '/android');
  assert.equal(open('/es', { base: '/es/' }), '/es/android');
  assert.equal(open('/es/?ref=x', { base: '/es/' }), '/es/android?ref=x');
});

test('it happens once: Home is Home after the Android page has been seen', () => {
  const store = new Map();
  assert.equal(open('/', { store }), '/android');
  assert.equal(open('/', { store }), null);
  const direct = new Map();
  assert.equal(open('/android', { store: direct }), null);
  assert.equal(open('/', { store: direct }), null);
});

test('nothing else is sent there', () => {
  assert.equal(open('/', { agent: DESKTOP, width: 1440 }), null);
  assert.equal(open('/about'), null);
  assert.equal(open('/support'), null);
  assert.equal(open('/#works-with'), null, 'a link to a part of Home');
  assert.equal(open('/', { framed: true }), null, 'a preview in a frame');
  assert.equal(open('/', { storageFails: true }), null, 'a browser that refuses storage');
  const bot = `${PHONE.replace('Pixel 9', 'Nexus 5X Build/MMB29P')} (compatible; Googlebot/2.1; +http://www.google.com/bot.html)`;
  assert.equal(open('/', { agent: bot }), null, 'a search engine');
});

test('the page plays only files that ship with the site', () => {
  const page = ['html', 'ts'].map((ext) => readFileSync(path.join(angular, `src/app/pages/android/android-page.component.${ext}`), 'utf8')).join('\n')
    + readFileSync(path.join(angular, 'src/app/pages/android/film.ts'), 'utf8');
  const files = [...new Set([...page.matchAll(/\/?assets\/android\/([\w.-]+\.(?:mp4|webp))/g)].map((m) => m[1]))];
  assert.ok(files.length >= 4, `media found: ${files.join(', ')}`);
  for (const file of files) {
    assert.ok(existsSync(path.join(root, 'showcase/assets/android', file)), file);
    // Each still has its clip; the page builds that name from the theme.
    assert.ok(existsSync(path.join(root, 'showcase/assets/android', file.replace(/webp$/, 'mp4'))), `${file}'s clip`);
  }
});
