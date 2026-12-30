'use strict';

/**
 * The Android page's promises that no build step checks:
 *   - the QR code on the page opens the download the button opens, in each of its three letters,
 *   - each of them is a whole code that looks like the letter,
 *   - a phone that opens Home starts on that page, once, and nothing else is sent there,
 *   - the clips on the page's phones are there in every language that is meant to have them,
 *   - the captions beside them name the buttons as the phone does,
 *   - a clip that is still loading shows no play button, and nothing waits for a script that never runs, and
 *   - no phone blackens Safari's bar on its way past.
 */

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { readFileSync, readdirSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const { videoTrack } = require('./helpers/video-track');

const root = path.resolve(__dirname, '..');
const angular = path.join(root, 'showcase', 'angular');
const release = JSON.parse(readFileSync(path.join(angular, 'src/app/core/android/android-release.json'), 'utf8'));
const qr = JSON.parse(readFileSync(path.join(angular, 'src/app/core/android/android-qr.json'), 'utf8'));
const index = readFileSync(path.join(angular, 'src/index.html'), 'utf8');
const template = readFileSync(path.join(angular, 'src/app/pages/android/android-page.component.html'), 'utf8');

test('the release file names one version everywhere', () => {
  assert.match(release.version, /^\d+\.\d+\.\d+$/);
  assert.ok(release.url.startsWith('https://github.com/fullselfbrowsing/'), release.url);
  assert.ok(release.url.endsWith(`/android-v${release.version}/fsb-for-android-v${release.version}.apk`), release.url);
  assert.ok(release.notesUrl.endsWith(`/releases/tag/android-v${release.version}`), release.notesUrl);
});

// The three codes the page goes through, as rows of 0 and 1.
const unpack = (packed) => {
  const bytes = Buffer.from(packed, 'base64');
  return Array.from({ length: qr.size }, (_, y) => Array.from({ length: qr.size }, (__, x) => (bytes[(y * qr.size + x) >> 3] >> (7 - ((y * qr.size + x) & 7))) & 1));
};
const letters = JSON.parse(readFileSync(path.join(angular, 'src/app/components/pixel-loader/pixel-sequence.json'), 'utf8')).letters;
const codes = qr.letters.map((packed, i) => ({ name: 'FSB'[i], dark: unpack(packed), letter: letters[i] }));

test('the codes are the ones the script draws for the address of the button', () => {
  assert.equal(codes.length, 3);
  execFileSync(process.execPath, [path.join(angular, 'scripts/build-android-qr.mjs'), '--check'], { stdio: 'pipe' });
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
  return { size, kind, bytes, blocks, home, bitAt };
}

// A block of bytes without a wrong one leaves no remainder (Reed and Solomon, over 256 values).
function countWrongBlocks(blocks, checkBytes) {
  const exp = [1];
  for (let i = 1; i < 255; i += 1) exp[i] = (exp[i - 1] << 1) ^ (exp[i - 1] > 127 ? 0x11d : 0);
  const times = (a, b) => (a && b ? exp[(exp.indexOf(a) + exp.indexOf(b)) % 255] : 0);
  return blocks.filter((block) => Array.from({ length: checkBytes }, (_, i) => block.reduce((sum, byte) => times(sum, exp[i]) ^ byte, 0)).some(Boolean)).length;
}

function readQr(dark) {
  const size = dark.length;
  // Fifteen squares beside the top left marker name the level and the mask.
  const places = [[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8], [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]];
  const format = places.reduce((bits, [x, y], i) => bits | (dark[y][x] << i), 0) ^ 0x5412;
  let rest = format >> 10;
  for (let i = 0; i < 10; i += 1) rest = (rest << 1) ^ ((rest >> 9) * 0x537);
  assert.equal(rest & 0x3ff, format & 0x3ff, 'the squares that name the level and the mask check out');
  const level = QR.levels[format >> 13];
  const maskPattern = (format >> 10) & 7;
  const mask = QR.masks[maskPattern];
  const layout = qrLayout((size - 17) / 4, level);

  const bytes = new Array(layout.bytes).fill(0);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const bit = layout.bitAt[y][x];
      if (bit >= 0 && dark[y][x] !== (mask(x, y) ? 1 : 0)) bytes[bit >> 3] |= 0x80 >> (bit & 7);
    }
  }
  const message = Array.from({ length: layout.blocks }, () => []);
  const check = Array.from({ length: layout.blocks }, () => []);
  bytes.forEach((byte, i) => {
    const { block, at } = layout.home[i];
    if (at >= 0) message[block][at] = byte;
    else check[block].push(byte);
  });
  const wrongBlocks = countWrongBlocks(message.map((block, i) => [...block, ...check[i]]), check[0].length);
  const stream = message.flat();
  let at = 0;
  const take = (count) => {
    let value = 0;
    for (let i = 0; i < count; i += 1, at += 1) value = (value << 1) | ((stream[at >> 3] >> (7 - (at & 7))) & 1);
    return value;
  };
  const mode = take(4);
  const length = take(size < 57 ? 8 : 16);
  return { level, maskPattern, mode, wrongBlocks, kind: layout.kind, text: Buffer.from(Array.from({ length }, () => take(8))).toString('utf8'), end: take(4) };
}

test('every letter of the QR code, read back square by square, says the address', () => {
  for (const { name, dark } of codes) {
    const code = readQr(dark);
    assert.equal(code.level, qr.level, name);
    assert.equal(code.mode, 4, `${name}: the address is written as bytes`);
    assert.equal(code.text, release.url, name);
    assert.equal(code.end, 0, `${name}: the four zeros after which readers stop`);
    assert.equal(code.wrongBlocks, 0, `${name}: a letter spends none of what the code can put right`);
  }
});

// The qrcode package draws codes too. The letters have its markers, timing lines and names of
// version, level and mask, square for square.
test('the letters keep the patterns a reader steers by', () => {
  const qrcode = require(path.join(root, 'mcp', 'node_modules', 'qrcode'));
  for (const { name, dark } of codes) {
    const { maskPattern, kind } = readQr(dark);
    const { size, data } = qrcode.create([{ data: Buffer.from(release.url), mode: 'byte' }], { version: (qr.size - 17) / 4, errorCorrectionLevel: qr.level, maskPattern }).modules;
    assert.equal(size, qr.size);
    const differ = dark.flatMap((row, y) => row.flatMap((on, x) => (kind[y][x] && on !== Number(Boolean(data[y * size + x])) ? [`${x},${y}`] : [])));
    assert.deepEqual(differ, [], name);
  }
});

// A letter is 3 by 5 pixels of 8 by 8 squares, in the middle of the code. Squares that hold
// the address cannot move, so a pixel is seldom all black or all white (decision 0078).
test('each letter of the QR code can be made out', () => {
  const PIXEL = 8;
  for (const { name, dark, letter } of codes) {
    const left = Math.ceil((qr.size - letter[0].length * PIXEL) / 2);
    const top = Math.ceil((qr.size - letter.length * PIXEL) / 2);
    letter.forEach((line, row) => [...line].forEach((cell, col) => {
      let black = 0;
      for (let y = 0; y < PIXEL; y += 1) for (let x = 0; x < PIXEL; x += 1) black += dark[top + row * PIXEL + y][left + col * PIXEL + x];
      const share = black / PIXEL ** 2;
      assert.ok(cell === '#' ? share >= 2 / 3 : share <= 1 / 3, `${name}: the pixel in row ${row + 1}, column ${col + 1} is ${Math.round(share * 100)}% black`);
    }));
  }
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

// A language on this list has its own clips. Any other gets the English ones.
const { languages } = JSON.parse(readFileSync(path.join(angular, 'src/app/core/android/android-clips.json'), 'utf8'));
const clips = path.join(root, 'showcase/assets/android');
const names = ['home', 'onboarding'].flatMap((clip) => ['dark', 'light'].map((theme) => `${clip}-${theme}`));
const inFolder = (language, file) => path.join(language === 'en' ? '' : language, file);

test('the clips on the site are the ones of the languages on the list, and no others', () => {
  const wanted = languages.flatMap((language) => names.flatMap((name) => ['mp4', 'webp'].map((type) => inFolder(language, `${name}.${type}`))));
  const found = readdirSync(clips, { recursive: true }).filter((file) => path.extname(file) && !file.split(path.sep).some((part) => part.startsWith('.')));
  assert.deepEqual(found.sort(), wanted.sort());
  assert.deepEqual([...template.matchAll(/clips\.folder \+ '([\w-]+)\.webp'/g)].map((m) => m[1]).sort(), [...names].sort());
});

test('every clip runs like the English one, which the page keeps its steps and its live date in time with', () => {
  const component = readFileSync(path.join(angular, 'src/app/pages/android/android-page.component.ts'), 'utf8');
  const video = (language, name) => videoTrack(readFileSync(path.join(clips, inFolder(language, `${name}.mp4`))));
  for (const name of names) {
    const english = video('en', name);
    const seconds = english.times.reduce((sum, time) => sum + time, 0);
    if (name.startsWith('onboarding')) assert.equal(seconds.toFixed(3), Number(component.match(/ONBOARDING_SECONDS = ([\d.]+);/)[1]).toFixed(3));
    for (const language of languages) {
      const clip = video(language, name);
      assert.deepEqual([clip.width, clip.height], [768, 1664], `${language} ${name}`);
      assert.deepEqual(clip.times, english.times, `${language} ${name} has other frames than the English clip`);
      // Going back to a step starts at a key frame.
      assert.ok(clip.longestRun * clip.times[0] <= 4, `${language} ${name} has a key frame every four seconds`);
      const still = readFileSync(path.join(clips, inFolder(language, `${name}.webp`)));
      assert.equal(still.toString('latin1', 8, 16), 'WEBPVP8 ', `${language} ${name}.webp`);
      assert.deepEqual([26, 28].map((at) => still.readUInt16LE(at) & 0x3fff), [768, 1664], `${language} ${name}.webp`);
    }
  }
});

test('a language that reads from right to left has clips of its own', () => {
  // The page mirrors the date, the clock and the status bar for it, and the phone in the English clips is not mirrored.
  const registry = readFileSync(path.join(angular, 'src/app/core/i18n/locale-constants.ts'), 'utf8');
  const locales = JSON.parse(registry.match(/LOCALES = (\[[^\]]+\])/)[1].replace(/'/g, '"'));
  const mirrored = locales.filter((code) => {
    const locale = new Intl.Locale(code);
    return (locale.getTextInfo?.() ?? locale.textInfo).direction === 'rtl';
  });
  assert.ok(mirrored.length > 0);
  for (const language of mirrored) assert.ok(languages.includes(language), language);
  for (const language of languages) assert.ok(locales.includes(language), `${language} is no language of the site`);
});

test('the steps on the page and in the READMEs quote the words on the phone', async () => {
  const { clipWords } = await import('../scripts/android-clips/words.mjs');
  // Letters and digits only: each text has its own quotation marks, apostrophes and spaces.
  const plain = (text) => text.replace(/<[^>]+>|&\w+;|[^\p{L}\p{M}\p{N}]+/gu, ' ').replace(/ +/g, ' ').trim();
  const steps = { turnOn: ['onboarding_get_started', 'onboarding_open_settings'], pair: ['onboarding_pair_phrase', 'onboarding_scan_code', 'consent_allow'] };
  for (const language of languages) {
    const suffix = language === 'en' ? '' : `.${language}`;
    const phone = clipWords('onboarding', language);
    const catalog = readFileSync(path.join(angular, `src/locale/messages${suffix}.xlf`), 'utf8');
    const readme = plain(readFileSync(path.join(root, `README${suffix}.md`), 'utf8'));
    for (const [step, words] of Object.entries(steps)) {
      const unit = catalog.split(`<trans-unit id="android.setup.${step}.body"`)[1].split('</trans-unit>')[0];
      const caption = plain(unit.split(suffix ? '<target' : '<source')[1]);
      for (const word of words) {
        assert.ok(plain(phone[word]), `${language} ${word}`);
        assert.ok(caption.includes(plain(phone[word])), `the page in ${language} does not say ${phone[word]}`);
        assert.ok(readme.includes(plain(phone[word])), `README${suffix}.md does not say ${phone[word]}`);
      }
    }
  }
});

// The browser inside Android apps covers a video that has no poster with a grey play button until its first frame.
// Every clip lies on its still, so its poster is a picture with nothing on it.
test('a clip that is still loading has a clear pixel for a poster', () => {
  const clips = template.match(/<video\b[^>]*>/g);
  assert.equal(clips.length, 2);
  for (const clip of clips) {
    const gif = Buffer.from(clip.match(/\sposter="data:image\/gif;base64,([^"]+)"/)?.[1] ?? '', 'base64');
    assert.equal(gif.toString('latin1', 0, 6), 'GIF89a', clip);
    assert.deepEqual([gif.readUInt16LE(6), gif.readUInt16LE(8)], [1, 1], 'one pixel');
    // Two colours, and a block that says one of them, the first, is see-through. The pixel has that one: after the
    // code that clears the table (4), its bits say 0, and then 5, the end.
    assert.equal(gif.toString('hex', 19, 27), '21f9040100000000');
    assert.equal(gif.toString('hex', 37), '02024401003b');
  }
});

test('without JavaScript the phones show their pictures at once', () => {
  const rules = index.match(/<noscript>\s*<style>([\s\S]*?)<\/style>/)?.[1] ?? '';
  for (const [part, rule] of [['unlit', 'display: none'], ['wait', 'display: none'], ['twirl', 'animation: none']]) {
    assert.match(template, new RegExp(`class="${part}"`), 'the page still has this part');
    assert.match(rules, new RegExp(`\\.scene \\.${part}\\b[^{}]*\\{ ${rule} !important; \\}`), part);
  }
  // Without scripts a browser lays its own player over every video, and these have nothing to play.
  assert.match(rules, /\.scene video\b[^{}]*\{ display: none !important; \}/, 'the clips');
});

// Safari on an iPhone paints its bar in the first colour it finds on a fixed element at the window's lower edge, and
// keeps it. Only a stage that is not fixed is left out, and only on screen: print lays the page out another way.
test('on an iPhone the stage is not fixed', () => {
  const styles = readFileSync(path.join(angular, 'src/app/pages/android/android-page.component.scss'), 'utf8');
  assert.match(styles, /@media screen \{\s*@supports \(-webkit-touch-callout: none\) \{\s*\.fsb-depth \{ position: absolute; \}\s*\}\s*\}/);
});
