import { Code, QR_CODES, QR_SIZE, codePath, movesPath, planShift } from './qr-letters';

/* The squares of the QR code on their way from one code to the next. That each code reads
   as the address is checked in tests/showcase-android-page.test.js. */
describe('the QR code that shifts into letters', () => {
  /* The black squares a path covers, as positions in the code. */
  function covered(path: string): number[] {
    const found = new Set<number>();
    for (const [, x, y, width] of path.matchAll(/M([\d.]+) ([\d.]+)h(\d+)v1h-\d+z/g)) {
      for (let i = 0; i < Number(width); i += 1) found.add(Number(y) * QR_SIZE + Number(x) + i);
    }
    return [...found].sort((a, b) => a - b);
  }
  const black = (code: Code): number[] => code.flatMap((on, at) => (on ? [at] : []));
  const turns = QR_CODES.map((code, turn) => ({ turn, code, next: QR_CODES[(turn + 1) % QR_CODES.length] }));

  it('has the plain code and one for each of the three letters', () => {
    expect(QR_CODES.length).toBe(4);
    for (const code of QR_CODES) expect(code.length).toBe(QR_SIZE * QR_SIZE);
  });

  it('draws every black square of a code and no other', () => {
    for (const code of QR_CODES) expect(covered(codePath(code))).toEqual(black(code));
  });

  it('starts a shift as the one code and ends it as the next', () => {
    for (const { turn, code, next } of turns) {
      const { stay, moves } = planShift(code, next, turn);
      expect(covered(stay + movesPath(moves, 0))).withContext(`start of shift ${turn}`).toEqual(black(code));
      expect(covered(stay + movesPath(moves, 1))).withContext(`end of shift ${turn}`).toEqual(black(next));
    }
  });

  it('moves only the squares that have to, and most of them a short way', () => {
    for (const { turn, code, next } of turns) {
      const { moves } = planShift(code, next, turn);
      const leaving = code.filter((on, at) => on && !next[at]).length;
      const arriving = code.filter((on, at) => !on && next[at]).length;
      expect(moves.length).withContext(`shift ${turn}`).toBe(Math.max(leaving, arriving));
      const ways = moves.map(({ x, y, toX, toY }) => Math.hypot(toX - x, toY - y)).sort((a, b) => a - b);
      expect(ways[Math.floor(ways.length / 2)]).withContext(`shift ${turn}`).toBeLessThanOrEqual(5);
    }
  });

  it('sends the squares off in a sweep, from another side each time', () => {
    const first = turns.map(({ turn, code, next }) => {
      const { moves } = planShift(code, next, turn);
      return moves.reduce((lead, move) => (move.after < lead.after ? move : lead));
    });
    expect(first[0].y).toBeLessThan(QR_SIZE / 4);
    expect(first[1].x).toBeLessThan(QR_SIZE / 4);
    expect(first[2].y).toBeGreaterThan((QR_SIZE * 3) / 4);
    expect(first[3].x).toBeGreaterThan((QR_SIZE * 3) / 4);
  });

  it('keeps every square inside the code all the way', () => {
    for (const { turn, code, next } of turns) {
      const { moves } = planShift(code, next, turn);
      for (let progress = 0; progress <= 1; progress += 0.1) {
        for (const [, x, y] of movesPath(moves, progress).matchAll(/M(-?[\d.]+) (-?[\d.]+)h/g)) {
          expect(Math.min(Number(x), Number(y))).toBeGreaterThanOrEqual(0);
          expect(Math.max(Number(x), Number(y))).toBeLessThanOrEqual(QR_SIZE - 1);
        }
      }
    }
  });
});
