import QR from '../../core/android/android-qr.json';

/* The QR code of the page, which goes from F to S to B and back to F. All three are whole
   codes for the same address (scripts/build-android-qr.mjs draws them), so a phone can read
   each one while it stands, but not while the squares are on their way to the next. The
   motion follows the app's privacy screen: every square goes at its own moment, and sparks
   fly all over the code. All of it is black. */

/** The code is this many squares a side. */
export const QR_SIZE = QR.size;

/** A letter stands this long, in milliseconds, for a phone to read it. */
export const REST_MS = 900;

/** One shift, from the first square that sets off to the last that arrives, in milliseconds. */
export const SHIFT_MS = 560;

/* One square is in the air for this part of a shift. */
const FLIGHT = 0.5;

/* The sparks: this many pairs of black squares trade places, this far apart. */
const TRADES = 250;
const TRADE_FROM = 4;
const TRADE_TO = 14;

/* The rows and columns the alignment squares sit on. */
const ALIGNMENT = [6, 28, 50];

/** The squares of a code row by row, 1 for black. */
export type Code = readonly number[];

export interface Move {
  readonly x: number;
  readonly y: number;
  readonly toX: number;
  readonly toY: number;
  /** When it sets off, as a part of the shift. */
  readonly after: number;
}

export interface Shift {
  /** The path of the squares that stay where they are. */
  readonly stay: string;
  readonly moves: readonly Move[];
}

export interface Frame {
  /** The path of the moving squares that have not set off yet, and of those that have landed. */
  readonly resting: string;
  /** The path of the squares in the air. */
  readonly flying: string;
}

function unpack(packed: string): Code {
  const bytes = atob(packed);
  return Array.from({ length: QR_SIZE * QR_SIZE }, (_, at) => (bytes.charCodeAt(at >> 3) >> (7 - (at & 7))) & 1);
}

/** F, S and B. */
export const QR_CODES: readonly Code[] = QR.letters.map(unpack);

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

/* The marks a reader finds the code by: the three corners, the names of the version, the level
   and the mask beside them, the two timing lines, and the alignment squares. */
function steers(at: number): boolean {
  const x = at % QR_SIZE;
  const y = Math.floor(at / QR_SIZE);
  const edge = QR_SIZE - 12;
  const aligned = (value: number): boolean => ALIGNMENT.some((centre) => Math.abs(value - centre) <= 2);
  return x === 6 || y === 6 || (x < 9 && (y < 9 || y > edge)) || (x > edge && y < 9) || (aligned(x) && aligned(y));
}

/** How the black squares of one code get to the places of the next. The nearest pairs are
    made first. Where one code has more black squares than the other, two fly to one place,
    or two leave from one, so no square appears or disappears on the way. Then the sparks:
    black squares of both codes that trade places. The same two codes always get the same plan. */
export function planShift(from: Code, to: Code): Shift {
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

  let seed = 1;
  const random = (): number => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
  const moves: Move[] = [];
  const move = (a: number, b: number): void => {
    moves.push({ x: a % QR_SIZE, y: Math.floor(a / QR_SIZE), toX: b % QR_SIZE, toY: Math.floor(b / QR_SIZE), after: random() * (1 - FLIGHT) });
  };

  const left = new Set<number>();
  const reached = new Set<number>();
  const pair = (a: number, b: number): void => {
    left.add(a);
    reached.add(b);
    move(a, b);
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

  const free = stay.flatMap((on, at) => (on && !steers(at) ? [at] : []));
  const take = (index: number): number => free.splice(index, 1)[0];
  for (let trade = 0; trade < TRADES && free.length; trade += 1) {
    const a = take(Math.floor(random() * free.length));
    const inReach = free.flatMap((b, index) => {
      const way = Math.hypot((a % QR_SIZE) - (b % QR_SIZE), Math.floor(a / QR_SIZE) - Math.floor(b / QR_SIZE));
      return way >= TRADE_FROM && way <= TRADE_TO ? [index] : [];
    });
    if (!inReach.length) continue;
    const b = take(inReach[Math.floor(random() * inReach.length)]);
    stay[a] = 0;
    stay[b] = 0;
    move(a, b);
    move(b, a);
  }
  return { stay: codePath(stay), moves };
}

/** The moving squares, `progress` of the way through the shift, from 0 to 1. */
export function shiftFrame(moves: readonly Move[], progress: number): Frame {
  let resting = '';
  let flying = '';
  for (const { x, y, toX, toY, after } of moves) {
    const way = (progress - after) / FLIGHT;
    if (way <= 0) resting += `M${x} ${y}h1v1h-1z`;
    else if (way >= 1) resting += `M${toX} ${toY}h1v1h-1z`;
    else {
      const eased = way < 0.5 ? 4 * way ** 3 : 1 - (2 - 2 * way) ** 3 / 2;
      flying += `M${(x + (toX - x) * eased).toFixed(2)} ${(y + (toY - y) * eased).toFixed(2)}h1v1h-1z`;
    }
  }
  return { resting, flying };
}
