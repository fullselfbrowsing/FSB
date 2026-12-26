'use strict';

/**
 * The Android page's two promises that no build step checks:
 *   - the QR code drawn on the page opens the download the button opens, and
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
  const drawings = MASKS.map((maskPattern) =>
    qrcode.create([{ data: Buffer.from(release.url), mode: 'byte' }], { errorCorrectionLevel: 'M', maskPattern }).modules);
  assert.equal(release.qrSize, drawings[0].size);
  assert.ok(drawings.map(drawing).includes(release.qrPath),
    `qrPath does not encode ${release.url}. Set it in android-release.json to:\n${drawing(drawings[5])}`);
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
