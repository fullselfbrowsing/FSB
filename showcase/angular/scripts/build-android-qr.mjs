#!/usr/bin/env node
// Draws the QR code of the Android page three times, once for each letter it goes through.
// All three are whole codes for the same address, and in each the noise of the code itself
// thickens into the F, the S or the B.
//
//   node scripts/build-android-qr.mjs            writes the three codes
//   node scripts/build-android-qr.mjs --check    fails when the file is out of date
//
// Run it when the address in android-release.json changes.
//
// How a letter gets in: the address fills less than half of the code. What follows it is
// filler that readers skip, and the check bytes follow from the filler. Flipping one bit of
// filler flips a known set of squares, so the bits to flip for a wanted picture are the
// solution of a set of equations over 0 and 1. The squares of the letter come first; the
// bits left over keep the rest of the code as the standard's own filler would have it, the
// same in all three. The squares that hold the address stay where they are: they are the
// stray ones in a letter. Russ Cox described the method at https://research.swtch.com/qart.
//
// Inputs:  src/app/core/android/android-release.json (the address)
//          src/app/components/pixel-loader/pixel-sequence.json (the shapes of the letters)
// Output:  src/app/core/android/android-qr.json

import { readFileSync, writeFileSync } from 'node:fs';

const file = (path) => new URL(`../src/app/${path}`, import.meta.url);
const read = (path) => readFileSync(file(path), 'utf8');
const OUTPUT = 'core/android/android-qr.json';

// Version 10 at level M, from the tables of the QR standard (ISO/IEC 18004).
const SIZE = 57;
const LEVEL = 'M';
const LEVEL_BITS = 0;
const VERSION_BITS = 0x0a4d3;
const ALIGNMENT = [6, 28, 50];
const BLOCKS = [43, 43, 43, 43, 44];
const CHECK_BYTES = 26;
const MESSAGE_BYTES = BLOCKS.reduce((sum, length) => sum + length, 0);
const MASKS = [
  (x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

// A pixel of a letter is 9 by 9 squares: nine blocks of 3 by 3, each with a hole in its
// middle. Solid pixels look like a stamp on the code, and more holes like a net. The letter
// stands on white, with this many clear squares around it, so that the noise ends before it.
const PIXEL = 9;
const CLEAR = 3;
const BLOCKY = (x, y) => x % 3 !== 1 || y % 3 !== 1;

/* ---- The squares every code has: markers, timing lines, version, level and mask ---- */

function patterns(mask) {
  const dark = Array.from({ length: SIZE }, () => new Array(SIZE).fill(false));
  const taken = Array.from({ length: SIZE }, () => new Array(SIZE).fill(false));
  const set = (x, y, on) => {
    if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return;
    dark[y][x] = Boolean(on);
    taken[y][x] = true;
  };
  for (let i = 0; i < SIZE; i += 1) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  const rings = (cx, cy, reach, light) => {
    for (let y = -reach; y <= reach; y += 1) {
      for (let x = -reach; x <= reach; x += 1) set(cx + x, cy + y, !light.includes(Math.max(Math.abs(x), Math.abs(y))));
    }
  };
  const last = SIZE - 7;
  for (const cy of ALIGNMENT) for (const cx of ALIGNMENT) if (![[6, 6], [6, last], [last, 6]].some(([x, y]) => x === cx && y === cy)) rings(cx, cy, 2, [1]);
  rings(3, 3, 4, [2, 4]);
  rings(SIZE - 4, 3, 4, [2, 4]);
  rings(3, SIZE - 4, 4, [2, 4]);
  for (let i = 0; i < 18; i += 1) {
    set(SIZE - 11 + (i % 3), Math.floor(i / 3), (VERSION_BITS >> i) & 1);
    set(Math.floor(i / 3), SIZE - 11 + (i % 3), (VERSION_BITS >> i) & 1);
  }
  const name = (LEVEL_BITS << 3) | mask;
  let rest = name;
  for (let i = 0; i < 10; i += 1) rest = (rest << 1) ^ ((rest >> 9) * 0x537);
  const format = ((name << 10) | rest) ^ 0x5412;
  const beside = [[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8], [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]];
  beside.forEach(([x, y], i) => set(x, y, (format >> i) & 1));
  for (let i = 0; i < 15; i += 1) set(i < 8 ? SIZE - 1 - i : 8, i < 8 ? 8 : SIZE - 15 + i, (format >> i) & 1);
  set(8, SIZE - 8, true);
  return { dark, taken };
}

/* ---- The bytes: the address, the filler, and the check bytes that follow from both ---- */

const EXP = [];
const LOG = [];
for (let i = 0, value = 1; i < 255; i += 1) {
  EXP[i] = value;
  LOG[value] = i;
  value = (value << 1) ^ (value > 127 ? 0x11d : 0);
}
const times = (a, b) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0);
let divisor = [1];
for (let i = 0; i < CHECK_BYTES; i += 1) divisor = [...divisor, 0].map((value, at) => value ^ (at ? times(divisor[at - 1], EXP[i]) : 0));

function checkBytes(message) {
  const rest = [...message, ...new Array(CHECK_BYTES).fill(0)];
  for (let i = 0; i < message.length; i += 1) {
    const lead = rest[i];
    if (lead) for (let j = 0; j <= CHECK_BYTES; j += 1) rest[i + j] ^= times(divisor[j], lead);
  }
  return rest.slice(message.length);
}

/* The message with the standard's own filler, and how many bits of it are the address. */
function plainMessage(address) {
  const text = Buffer.from(address, 'utf8');
  // Bytes mode, the length, the address, and the four zeros after which readers stop.
  const bits = [...'0100', ...text.length.toString(2).padStart(16, '0'), ...[...text].flatMap((byte) => [...byte.toString(2).padStart(8, '0')]), ...'0000'];
  const used = bits.length;
  if (used > MESSAGE_BYTES * 8) throw new Error(`The address has ${text.length} bytes, more than this code can hold`);
  while (bits.length % 8) bits.push('0');
  const bytes = bits.join('').match(/.{8}/g).map((byte) => parseInt(byte, 2));
  for (let filler = 0xec; bytes.length < MESSAGE_BYTES; filler ^= 0xec ^ 0x11) bytes.push(filler);
  return { bytes, used };
}

/* Where each bit of each block sits: `block`, and `bit` counted through its message and check bytes. */
function places(taken) {
  const order = [];
  for (let at = 0; at < Math.max(...BLOCKS); at += 1) BLOCKS.forEach((length, block) => at < length && order.push({ block, byte: at }));
  for (let at = 0; at < CHECK_BYTES; at += 1) BLOCKS.forEach((length, block) => order.push({ block, byte: length + at }));
  const found = [];
  for (let right = SIZE - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < SIZE; step += 1) {
      for (const x of [right, right - 1]) {
        const y = (right + 1) & 2 ? step : SIZE - 1 - step;
        if (taken[y][x]) continue;
        const { block, byte } = order[found.length >> 3];
        found.push({ x, y, block, bit: byte * 8 + (found.length & 7) });
      }
    }
  }
  return found;
}

/* For each bit of a block, the filler bits that flip it, as the bits of one number. */
function flips(length, firstFree) {
  const rows = new Array((length + CHECK_BYTES) * 8).fill(0n);
  for (let bit = firstFree; bit < length * 8; bit += 1) {
    const unknown = 1n << BigInt(bit - firstFree);
    const message = new Array(length).fill(0);
    message[bit >> 3] = 0x80 >> (bit & 7);
    [...message, ...checkBytes(message)].forEach((byte, at) => {
      for (let i = 0; i < 8; i += 1) if (byte & (0x80 >> i)) rows[at * 8 + i] |= unknown;
    });
  }
  return rows;
}

const parity = (value) => {
  let odd = 0;
  for (let rest = value; rest; rest &= rest - 1n) odd ^= 1;
  return odd;
};

/* Meets the wishes in order, each a set of unknowns and the flip it should add up to. A wish
   that contradicts the ones before it is dropped. Returns the unknowns to flip. */
function solve(wishes, unknowns) {
  const kept = [];
  for (const wish of wishes) {
    if (kept.length === unknowns) break;
    let { row, flip } = wish;
    for (const { lead, row: other, flip: otherFlip } of kept) {
      if (row & lead) {
        row ^= other;
        flip ^= otherFlip;
      }
    }
    if (row) kept.push({ lead: row & -row, row, flip });
  }
  let answer = 0n;
  for (const { lead, row, flip } of kept.reverse()) if (parity(row & answer) !== flip) answer |= lead;
  return answer;
}

/* ---- The pictures ---- */

/* Where a letter starts, in the middle of the code. */
const corner = (letter) => ({ left: Math.ceil((SIZE - letter[0].length * PIXEL) / 2), top: Math.ceil((SIZE - letter.length * PIXEL) / 2) });

/* What the letter asks of the middle of the code: true for black, false for white. */
function wanted(letter) {
  const { left, top } = corner(letter);
  const right = left + letter[0].length * PIXEL;
  const bottom = top + letter.length * PIXEL;
  return (x, y) => {
    if (x < left - CLEAR || y < top - CLEAR || x >= right + CLEAR || y >= bottom + CLEAR) return undefined;
    return letter[Math.floor((y - top) / PIXEL)]?.[Math.floor((x - left) / PIXEL)] === '#' && BLOCKY(x - left, y - top);
  };
}

/* The share of squares that are right in the weakest pixel of the letter. */
function weakest(code, letter) {
  const { left, top } = corner(letter);
  const wish = wanted(letter);
  return Math.min(...letter.flatMap((line, row) => [...line].map((_cell, col) => {
    let right = 0;
    for (let y = top + row * PIXEL; y < top + (row + 1) * PIXEL; y += 1) for (let x = left + col * PIXEL; x < left + (col + 1) * PIXEL; x += 1) right += code[y][x] === wish(x, y) ? 1 : 0;
    return right / PIXEL ** 2;
  })));
}

/* The same shuffle every time: the squares that miss their wish end up spread, not in a row. */
function shuffled(list) {
  let seed = 1;
  const next = () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
  return list.map((item) => ({ item, key: next() })).sort((a, b) => a.key - b.key).map(({ item }) => item);
}

function draw(address, letters) {
  const { bytes, used } = plainMessage(address);
  const { taken } = patterns(0);
  const squares = places(taken);
  const blocks = BLOCKS.map((length, block) => {
    const start = BLOCKS.slice(0, block).reduce((sum, before) => sum + before, 0);
    const message = bytes.slice(start, start + length);
    const firstFree = Math.min(length * 8, Math.max(0, used - start * 8));
    return { all: [...message, ...checkBytes(message)], firstFree, unknowns: length * 8 - firstFree, flips: flips(length, firstFree), squares: shuffled(squares.filter((square) => square.block === block)) };
  });
  const bitOf = ({ all }, bit) => (all[bit >> 3] >> (7 - (bit & 7))) & 1;

  const drawings = MASKS.map((mask, index) => {
    const plain = patterns(index).dark;
    for (const { x, y, block, bit } of squares) plain[y][x] = Boolean(bitOf(blocks[block], bit) ^ mask(x, y));
    const drawn = letters.map((letter) => {
      const wish = wanted(letter);
      const code = plain.map((row) => [...row]);
      for (const block of blocks) {
        const inside = block.squares.filter(({ x, y }) => wish(x, y) !== undefined);
        const outside = block.squares.filter(({ x, y }) => wish(x, y) === undefined);
        const answer = solve([
          ...inside.map(({ x, y, bit }) => ({ row: block.flips[bit], flip: plain[y][x] === wish(x, y) ? 0 : 1 })),
          ...outside.map(({ bit }) => ({ row: block.flips[bit], flip: 0 })),
        ], block.unknowns);
        for (const { x, y, bit } of block.squares) if (parity(block.flips[bit] & answer)) code[y][x] = !code[y][x];
      }
      return code;
    });
    return { worst: Math.min(...drawn.map((code, i) => weakest(code, letters[i]))), codes: drawn };
  });
  // One mask for all three, so the squares that need not move stay where they are.
  return drawings.reduce((best, drawing) => (drawing.worst > best.worst ? drawing : best));
}

/* The squares row by row, eight to a byte, black as 1. */
function pack(code) {
  const bits = code.flat();
  return Buffer.from(Array.from({ length: Math.ceil(bits.length / 8) }, (_, at) => bits.slice(at * 8, at * 8 + 8).reduce((byte, on, i) => byte | (on ? 0x80 >> i : 0), 0))).toString('base64');
}

const { url } = JSON.parse(read('core/android/android-release.json'));
const { letters } = JSON.parse(read('components/pixel-loader/pixel-sequence.json'));
const { worst, codes } = draw(url, letters);
const output = `${JSON.stringify({ size: SIZE, level: LEVEL, letters: codes.map(pack) }, null, 2)}\n`;

if (process.argv.includes('--check')) {
  if (read(OUTPUT) !== output) {
    console.error('[build-android-qr] android-qr.json is out of date. Run: node scripts/build-android-qr.mjs');
    process.exit(1);
  }
  console.log('[build-android-qr] android-qr.json is up to date');
} else {
  writeFileSync(file(OUTPUT), output);
  console.log(`[build-android-qr] drew ${letters.length} letters for ${url}; in the weakest pixel of a letter ${Math.round(worst * 100)}% of the squares are right`);
}
