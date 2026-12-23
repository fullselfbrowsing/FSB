// Writes PrivacyPixels.kt, the privacy screen's pixels, from the owner's design page.
//
//   node scripts/build-privacy-pixels.mjs          write the file
//   node scripts/build-privacy-pixels.mjs --check  fail when the file is not what the page says
//
// The page draws one 384 x 832 screen as 25 columns of pixels. Every pixel is a rectangle in an SVG path, and every
// path is one group that changes together: its colour, its strength, and its place in a CSS animation. This keeps the
// place as a column and a row, and everything else as it is written.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const PAGE = 'design/fsb/locked/html/PrivacyScreen.html';
const TARGET = 'android/app/src/main/java/com/fullselfbrowsing/phone/session/PrivacyPixels.kt';

const PITCH = 384 / 25;
const FIRST = 1.3;
const SIZE = 12.76;
/** The page writes a place to one decimal. */
const ROUNDING = 0.06;
const ROWS = 55;
const COLUMNS = 25;

const page = readFileSync(join(root, PAGE), 'utf8');

function fail(why) {
  throw new Error(`${PAGE}: ${why}`);
}

function attribute(tag, name) {
  return new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(tag)?.[1];
}

/** A place on the page, in pixels from the edge, as the column or the row it is. */
function step(place, count) {
  const index = Math.round((place - FIRST) / PITCH);
  if (Math.abs(index * PITCH + FIRST - place) > ROUNDING || index < 0 || index >= count) fail(`a pixel is off the grid at ${place}`);
  return index;
}

/** The pixels of one path: the column as a letter and the row as two digits. */
function cells(d) {
  const found = [];
  const rest = d.replace(/M([\d.]+) ([\d.]+)h([\d.]+)v([\d.]+)h-([\d.]+)z/g, (_, x, y, w, h, back) => {
    if ([w, h, back].some((size) => Number(size) !== SIZE)) fail(`a pixel is not ${SIZE} wide`);
    found.push(String.fromCharCode(97 + step(Number(x), COLUMNS)) + String(step(Number(y), ROWS)).padStart(2, '0'));
    return '';
  });
  if (rest.trim() || !found.length) fail(`a path is not made of pixels: ${rest.slice(0, 40)}`);
  return found.join('');
}

const milliseconds = (seconds) => Math.round(Number(seconds) * 1000);
const decimal = (value) => {
  const number = Number(value);
  if (Number.isNaN(number)) fail(`not a number: ${value}`);
  return `${number}f`;
};

/** `name 3.384s linear -0.727s infinite`, one or two of them. */
function animations(style) {
  return [...(style ?? '').replace(/^animation:/, '').split(',').filter(Boolean)].map((one) => {
    const parts = /^(\w+) ([\d.]+)s (linear|step-end) -([\d.]+)s infinite$/.exec(one.trim());
    if (!parts) fail(`an animation this script does not know: ${one}`);
    return { name: parts[1], period: milliseconds(parts[2]), steps: parts[3] === 'step-end', delay: milliseconds(parts[4]) };
  });
}

function svg() {
  const start = page.indexOf('<svg aria-hidden="true" width="384" height="832"');
  const end = page.indexOf('</svg>', start);
  if (start < 0 || end < 0) fail('no pixels');
  return page.slice(page.indexOf('>', start) + 1, end);
}

const off = [];
const groups = [];
const timing = new Map();
let within = 1;
for (const [, name, tag] of svg().matchAll(/<(\/?\w+)([^>]*?)\/?>/g)) {
  if (name === 'g') within = Number(attribute(tag, 'opacity'));
  else if (name === '/g') within = 1;
  else if (name === 'path') {
    const fill = attribute(tag, 'fill').slice(1);
    const strength = attribute(tag, 'fill-opacity') ?? '1';
    if (attribute(tag, 'class') !== 'px') {
      off.push({ fill, strength, cells: cells(attribute(tag, 'd')) });
      continue;
    }
    const moves = animations(attribute(tag, 'style'));
    moves.forEach((move) => {
      if ((timing.get(move.name) ?? move.steps) !== move.steps) fail(`${move.name} runs two ways`);
      timing.set(move.name, move.steps);
    });
    groups.push({ fill, strength, shown: attribute(tag, 'opacity') !== '0', within, moves, cells: cells(attribute(tag, 'd')) });
  } else fail(`an element this script does not know: ${name}`);
}

/** The stops of `@keyframes name`, each as its percentage with the values it sets. */
function keyframes(name) {
  const body = new RegExp(`@keyframes ${name}\\{((?:[^{}]+\\{[^{}]*\\})+)\\}`).exec(page)?.[1];
  if (!body) fail(`no @keyframes ${name}`);
  const stops = [];
  for (const [, at, values] of body.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const set = Object.fromEntries(values.split(';').filter(Boolean).map((pair) => pair.split(':')));
    const amount = set.opacity ?? set['fill-opacity'];
    if (amount === undefined) fail(`${name} sets something else: ${values}`);
    for (const one of at.split(',')) stops.push([Number.parseFloat(one), Number(amount), set.fill?.slice(1)].filter((v) => v !== undefined).join(' '));
  }
  return stops;
}

const quote = (text, indent) => {
  const lines = text.match(/.{1,99}/g);
  return lines.map((line, i) => `${i ? indent : ''}"${line}"`).join(' +\n');
};
const move = ({ name, period, delay }) => `Move("${name}", ${period}, ${delay})`;

const out = `package com.fullselfbrowsing.phone.session

// Written by scripts/build-privacy-pixels.mjs from ${PAGE}.
// Do not edit it by hand: PrivacyPixelsTest reads the page again and fails when the two differ.

/**
 * The privacy screen's pixels as the owner's design draws them on its 384 x 832 screen, ${COLUMNS} columns by ${ROWS} rows. A
 * pixel is written as its column, from a, and its row in two digits. [PrivacyPainter] draws them.
 */
internal object PrivacyPixels {
    const val COLUMNS = ${COLUMNS}
    const val ROWS = ${ROWS}

    /** An animation of a group: its [frames], how long one round takes, and how far into it the group starts. */
    class Move(val frames: String, val periodMs: Int, val aheadMs: Int)

    /**
     * Pixels that change together. [strength] is the fill's own opacity and [within] that of what holds them. [shown] is
     * false for pixels that are off until an animation turns them on. [moves] run together.
     */
    class Group(
        val fill: Int,
        val strength: Float,
        val shown: Boolean,
        val within: Float,
        val moves: List<Move>,
        val cells: String,
    )

    /** Pixels that stay as they are. */
    class Still(val fill: Int, val strength: Float, val cells: String)

    /** Every pixel of [cells], as its column and its row. */
    inline fun each(cells: String, use: (column: Int, row: Int) -> Unit) {
        for (i in cells.indices step 3) use(cells[i] - 'a', (cells[i + 1] - '0') * 10 + (cells[i + 2] - '0'))
    }

    /** Animations that hold each value until the next. The others move between them evenly. */
    val steps = setOf(${[...timing].filter(([, steps]) => steps).map(([name]) => `"${name}"`).sort().join(', ')})

    /** Each animation's stops: the percentage, the opacity, and the fill where it changes. */
    val frames = mapOf(
${[...timing.keys()].sort().map((name) => `        "${name}" to listOf(\n${keyframes(name).map((stop) => `            "${stop}",`).join('\n')}\n        ),`).join('\n')}
    )

    /** The grid itself: every pixel, unlit, in one of ${off.length} strengths. */
    val off = listOf(
${off.map((one) => `        Still(0xff${one.fill}.toInt(), ${decimal(one.strength)},\n            ${quote(one.cells, '                ')}),`).join('\n')}
    )

    /** What moves over the grid, in the order it is painted: specks, the letters with their edges, sparks, and the tap. */
    val groups = listOf(
${groups.map((one) => `        Group(0xff${one.fill}.toInt(), ${decimal(one.strength)}, ${one.shown}, ${decimal(one.within)}, listOf(${one.moves.map(move).join(', ')}),\n            ${quote(one.cells, '                ')}),`).join('\n')}
    )
}
`;

const path = join(root, TARGET);
if (process.argv.includes('--check')) {
  let now = '';
  try { now = readFileSync(path, 'utf8'); } catch { /* reported below */ }
  if (now !== out) {
    console.error(`${TARGET} is not what ${PAGE} says. Run node scripts/build-privacy-pixels.mjs.`);
    process.exit(1);
  }
  console.log('privacy pixels match the design');
} else {
  writeFileSync(path, out);
  console.log(`wrote ${TARGET}: ${off.length} still groups, ${groups.length} moving groups, ${timing.size} animations`);
}
