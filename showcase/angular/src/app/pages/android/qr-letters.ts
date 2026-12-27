import QR from '../../core/android/android-qr.json';

/* The QR code of the page and the three it shifts into. All four are whole codes for the
   same address (scripts/build-android-qr.mjs draws them), so a phone can read the code in
   every one of them, and between two only while the squares are on their way. */

/** The code is this many squares a side. */
export const QR_SIZE = QR.size;

/** One shift, from the first square that sets off to the last that arrives, in milliseconds. */
export const SHIFT_MS = 700;

/* The last square sets off this far into a shift. */
const STAGGER = 0.35;

/* The side each shift starts from, in turn: top, left, bottom, right. */
const SIDES: readonly ((x: number, y: number) => number)[] = [
  (_x, y) => y,
  (x) => x,
  (_x, y) => 1 - y,
  (x) => 1 - x,
];

/** The squares of a code row by row, 1 for black. */
export type Code = readonly number[];

export interface Move {
  readonly x: number;
  readonly y: number;
  readonly toX: number;
  readonly toY: number;
  /** When it sets off, from 0 to STAGGER of the shift. */
  readonly after: number;
}

export interface Shift {
  /** The path of the squares that are black before and after. */
  readonly stay: string;
  readonly moves: readonly Move[];
}

function unpack(packed: string): Code {
  const bytes = atob(packed);
  return Array.from({ length: QR_SIZE * QR_SIZE }, (_, at) => (bytes.charCodeAt(at >> 3) >> (7 - (at & 7))) & 1);
}

/** The plain code first, then F, S and B. */
export const QR_CODES: readonly Code[] = [QR.plain, ...QR.letters].map(unpack);

/** A code as an SVG path, one box per run of black squares. */
export function codePath(code: Code): string {
  let path = '';
  for (let at = 0; at < code.length; at += 1) {
    if (!code[at]) continue;
    const x = at % QR_SIZE;
    let width = 1;
    while (x + width < QR_SIZE && code[at + width]) width += 1;
    path += `M${x} ${Math.floor(at / QR_SIZE)}h${width}v1h-${width}z`;
    at += width - 1;
  }
  return path;
}

/** How the black squares of one code get to the places of the next. The nearest pairs are
    made first. Where one code has more black squares than the other, two slide into one
    place, or two leave from one, so no square appears or disappears on the way. */
export function planShift(from: Code, to: Code, turn: number): Shift {
  const leaving: number[] = [];
  const arriving: number[] = [];
  const stay = from.map((on, at) => {
    if (on && !to[at]) leaving.push(at);
    if (!on && to[at]) arriving.push(at);
    return on && to[at] ? 1 : 0;
  });

  // Every pair as one number, distance before pair, so sorting puts the nearest first.
  const count = leaving.length * arriving.length;
  const pairs = new Float64Array(count);
  leaving.forEach((a, i) => arriving.forEach((b, j) => {
    const dx = (a % QR_SIZE) - (b % QR_SIZE);
    const dy = Math.floor(a / QR_SIZE) - Math.floor(b / QR_SIZE);
    pairs[i * arriving.length + j] = (dx * dx + dy * dy) * count + i * arriving.length + j;
  }));
  pairs.sort();

  const side = SIDES[turn % SIDES.length];
  const moves: Move[] = [];
  const left = new Set<number>();
  const reached = new Set<number>();
  const pair = (a: number, b: number): void => {
    left.add(a);
    reached.add(b);
    const x = a % QR_SIZE;
    const y = Math.floor(a / QR_SIZE);
    moves.push({ x, y, toX: b % QR_SIZE, toY: Math.floor(b / QR_SIZE), after: side(x / QR_SIZE, y / QR_SIZE) * STAGGER });
  };
  const each = (visit: (a: number, b: number) => void): void => pairs.forEach((key) => {
    const at = key % count;
    visit(leaving[Math.floor(at / arriving.length)], arriving[at % arriving.length]);
  });
  each((a, b) => {
    if (!left.has(a) && !reached.has(b)) pair(a, b);
  });
  each((a, b) => {
    if (!left.has(a) || !reached.has(b)) pair(a, b);
  });
  return { stay: codePath(stay), moves };
}

/** The moving squares as an SVG path, `progress` of the way through the shift, from 0 to 1. */
export function movesPath(moves: readonly Move[], progress: number): string {
  let path = '';
  for (const { x, y, toX, toY, after } of moves) {
    const way = Math.min(1, Math.max(0, (progress - after) / (1 - STAGGER)));
    const eased = way < 0.5 ? 4 * way ** 3 : 1 - (2 - 2 * way) ** 3 / 2;
    path += `M${(x + (toX - x) * eased).toFixed(2)} ${(y + (toY - y) * eased).toFixed(2)}h1v1h-1z`;
  }
  return path;
}
