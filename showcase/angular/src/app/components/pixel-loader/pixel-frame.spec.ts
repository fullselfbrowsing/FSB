import { PIXEL_COLS, PIXEL_COUNT, PIXEL_FAINT, PIXEL_LETTER_MS, PIXEL_ROWS, pixelFrame, pixelOpacity, pixelScale } from './pixel-frame';
import SEQUENCE from './pixel-sequence.json';

/* The letter cycle that the loader on Home and the QR code on the Android page both draw. */
describe('pixelFrame', () => {
  const HELD = SEQUENCE.revealMs + SEQUENCE.holdMs / 2;
  const RESTING = PIXEL_LETTER_MS - SEQUENCE.blankMs / 2;
  const dark = new Array<number>(PIXEL_COUNT).fill(0);

  /* A frame as the rows of '#' and '.' that pixel-sequence.json spells its letters in. */
  function rows(frame: readonly number[]): string[] {
    return Array.from({ length: PIXEL_ROWS }, (_, row) =>
      frame.slice(row * PIXEL_COLS, (row + 1) * PIXEL_COLS).map((amount) => (amount === 1 ? '#' : amount === 0 ? '.' : '?')).join(''));
  }

  it('holds F, then S, then B, and starts over with F', () => {
    const turns = [...SEQUENCE.letters, SEQUENCE.letters[0]];
    turns.forEach((letter, turn) => {
      expect(rows(pixelFrame(turn * PIXEL_LETTER_MS + HELD))).withContext(`turn ${turn}`).toEqual(letter);
    });
    expect(SEQUENCE.letters.length).toBe(3);
  });

  it('shows nothing before a letter sweeps in and after it has swept out', () => {
    expect(pixelFrame(0)).toEqual(dark);
    for (let turn = 0; turn < 9; turn += 1) {
      expect(pixelFrame(turn * PIXEL_LETTER_MS + RESTING)).withContext(`turn ${turn}`).toEqual(dark);
    }
  });

  it('lights a letter in a sweep: halfway in, its dots are not all equally lit', () => {
    for (let turn = 0; turn < 8; turn += 1) {
      const letter = SEQUENCE.letters[turn % SEQUENCE.letters.length].join('');
      const lit = pixelFrame(turn * PIXEL_LETTER_MS + SEQUENCE.revealMs / 2).filter((_, index) => letter.charAt(index) === '#');
      expect(Math.min(...lit)).withContext(`direction ${turn}`).toBeLessThan(Math.max(...lit));
      expect(Math.min(...lit)).toBeGreaterThanOrEqual(0);
      expect(Math.max(...lit)).toBeLessThanOrEqual(1);
    }
  });

  it('never lights a dot outside the letter in hand', () => {
    for (let time = 0; time < PIXEL_LETTER_MS * 3; time += 37) {
      const letter = SEQUENCE.letters[Math.floor(time / PIXEL_LETTER_MS)].join('');
      pixelFrame(time).forEach((amount, index) => {
        if (letter.charAt(index) !== '#') expect(amount).withContext(`${time} ms, dot ${index}`).toBe(0);
      });
    }
  });

  it('fills the array it is given, and reads a time that is no number as the start', () => {
    const into = new Array<number>(PIXEL_COUNT).fill(9);
    expect(pixelFrame(HELD, into)).toBe(into);
    expect(rows(into)).toEqual(SEQUENCE.letters[0]);
    expect(pixelFrame(Number.NaN)).toEqual(dark);
    expect(pixelFrame(-50)).toEqual(dark);
  });

  it('draws an unlit dot faint and small, a lit one full', () => {
    expect(pixelOpacity(0, PIXEL_FAINT.light)).toBe(0.13);
    expect(pixelOpacity(0, PIXEL_FAINT.dark)).toBe(0.18);
    expect(pixelOpacity(1, PIXEL_FAINT.light)).toBeCloseTo(1, 10);
    expect(pixelScale(0)).toBe(0.82);
    expect(pixelScale(1)).toBeCloseTo(1, 10);
  });
});
