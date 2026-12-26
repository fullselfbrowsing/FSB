import SEQUENCE from './pixel-sequence.json';

/* The F, S, B letter cycle as numbers: how lit each dot of the grid is at a moment.
   The loader draws it with boxes, and the QR code on the Android page with squares. */

type DirectionFn = (row: number, col: number) => number;

const LETTERS = SEQUENCE.letters;
export const PIXEL_ROWS = LETTERS[0].length;
export const PIXEL_COLS = LETTERS[0][0].length;
export const PIXEL_COUNT = PIXEL_ROWS * PIXEL_COLS;
const { revealMs: REVEAL_MS, holdMs: HOLD_MS, exitMs: EXIT_MS, blankMs: BLANK_MS, stagger: FADE } = SEQUENCE;
/** One letter's turn: it sweeps in, holds, sweeps out, and the grid rests. */
export const PIXEL_LETTER_MS = REVEAL_MS + HOLD_MS + EXIT_MS + BLANK_MS;

/** How visible an unlit dot stays, on a light and on a dark ground. */
export const PIXEL_FAINT = { light: 0.13, dark: 0.18 } as const;

/* Where a sweep starts, one direction per letter. scripts/build-readme-art.mjs mirrors
   these, in order. */
const DIRECTIONS: readonly DirectionFn[] = [
  (row) => row / (PIXEL_ROWS - 1),
  (_row, col) => col / (PIXEL_COLS - 1),
  (row) => (PIXEL_ROWS - 1 - row) / (PIXEL_ROWS - 1),
  (_row, col) => (PIXEL_COLS - 1 - col) / (PIXEL_COLS - 1),
  (row, col) => (row / (PIXEL_ROWS - 1) + col / (PIXEL_COLS - 1)) / 2,
  (row, col) => (row / (PIXEL_ROWS - 1) + (PIXEL_COLS - 1 - col) / (PIXEL_COLS - 1)) / 2,
  (row, col) => ((PIXEL_ROWS - 1 - row) / (PIXEL_ROWS - 1) + (PIXEL_COLS - 1 - col) / (PIXEL_COLS - 1)) / 2,
  (row, col) => ((PIXEL_ROWS - 1 - row) / (PIXEL_ROWS - 1) + col / (PIXEL_COLS - 1)) / 2,
];

function smoothStep(value: number): number {
  const clamped = Math.max(0, Math.min(1, value));
  return clamped * clamped * (3 - 2 * clamped);
}

/** How lit each dot is, from 0 to 1, `elapsed` milliseconds into the cycle. The dots run
    row by row, and `into` is filled and returned so a frame loop makes no new array. */
export function pixelFrame(elapsed: number, into: number[] = []): number[] {
  const time = Number.isFinite(elapsed) ? Math.max(0, elapsed) : 0;
  const globalIndex = Math.floor(time / PIXEL_LETTER_MS);
  const letter = LETTERS[globalIndex % LETTERS.length] ?? LETTERS[0];
  const direction = DIRECTIONS[globalIndex % DIRECTIONS.length] ?? DIRECTIONS[0];
  const localTime = time - globalIndex * PIXEL_LETTER_MS;
  const revealProgress = Math.min(localTime / REVEAL_MS, 1);
  const exiting = localTime >= REVEAL_MS + HOLD_MS;
  const exitProgress = exiting ? Math.min((localTime - (REVEAL_MS + HOLD_MS)) / EXIT_MS, 1) : 0;

  for (let index = 0; index < PIXEL_COUNT; index += 1) {
    const row = Math.floor(index / PIXEL_COLS);
    const col = index % PIXEL_COLS;
    let amount = 0;

    if (letter[row]?.charAt(col) === '#') {
      const offset = direction(row, col);
      amount = smoothStep((revealProgress - offset * FADE) / (1 - FADE));
      if (exiting) {
        amount *= 1 - smoothStep((exitProgress - offset * FADE) / (1 - FADE));
      }
    }

    into[index] = amount;
  }
  return into;
}

/** A dot's opacity: `faint` while unlit, full when lit. */
export function pixelOpacity(amount: number, faint: number): number {
  return faint + (1 - faint) * amount;
}

/** A dot's size: it grows a little as it lights. */
export function pixelScale(amount: number): number {
  return 0.82 + 0.18 * amount;
}
