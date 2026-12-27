import { Code, QR_CODES, QR_SIZE, Shift, codePath, planShift, shiftFrame } from './qr-letters';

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
  const shifts = QR_CODES.map((code, i) => {
    const next = QR_CODES[(i + 1) % QR_CODES.length];
    return { name: `${'FSB'[i]} to ${'FSB'[(i + 1) % 3]}`, code, next, plan: planShift(code, next) };
  });
  const at = ({ x, y }: { x: number; y: number }): number => y * QR_SIZE + x;
  const frame = ({ moves }: Shift, progress: number): string => {
    const { resting, flying } = shiftFrame(moves, progress);
    return resting + flying;
  };

  it('has one code for each of the three letters', () => {
    expect(QR_CODES.length).toBe(3);
    for (const code of QR_CODES) expect(code.length).toBe(QR_SIZE * QR_SIZE);
  });

  it('draws every black square of a code and no other', () => {
    for (const code of QR_CODES) expect(covered(codePath(code))).toEqual(black(code));
  });

  it('starts a shift as the one code and ends it as the next, with nothing in the air', () => {
    for (const { name, code, next, plan } of shifts) {
      expect(covered(plan.stay + frame(plan, 0))).withContext(`start of ${name}`).toEqual(black(code));
      expect(covered(plan.stay + frame(plan, 1))).withContext(`end of ${name}`).toEqual(black(next));
      for (const progress of [0, 1]) expect(shiftFrame(plan.moves, progress).flying).withContext(name).toBe('');
    }
  });

  it('sends hundreds of squares flying, each from a black place to a black place', () => {
    for (const { name, code, next, plan } of shifts) {
      expect(plan.moves.length).withContext(name).toBeGreaterThanOrEqual(700);
      for (const { x, y, toX, toY } of plan.moves) {
        expect(code[at({ x, y })]).withContext(`${name}, from ${x},${y}`).toBe(1);
        expect(next[at({ x: toX, y: toY })]).withContext(`${name}, to ${toX},${toY}`).toBe(1);
      }
      const half = shiftFrame(plan.moves, 0.5).flying.match(/M/g)?.length ?? 0;
      expect(half).withContext(`${name}, in the air halfway`).toBeGreaterThan(plan.moves.length / 2);
    }
  });

  it('lets the squares go at their own moments, all over the code from the first on', () => {
    for (const { name, plan } of shifts) {
      const first = [...plan.moves].sort((a, b) => a.after - b.after).slice(0, 100);
      for (const part of [(x: number, y: number) => x < 28 && y < 28, (x: number, y: number) => x > 28 && y < 28, (x: number, y: number) => x < 28 && y > 28, (x: number, y: number) => x > 28 && y > 28]) {
        expect(first.filter(({ x, y }) => part(x, y)).length).withContext(name).toBeGreaterThan(5);
      }
    }
  });

  it('never moves the marks a reader finds the code by', () => {
    const near = (x: number, y: number, left: number, top: number, side: number): boolean => x >= left && x < left + side && y >= top && y < top + side;
    const alignment = [[28, 6], [6, 28], [28, 28], [50, 28], [28, 50], [50, 50]];
    for (const { name, plan } of shifts) {
      const touched = plan.moves.flatMap(({ x, y, toX, toY }) => [[x, y], [toX, toY]]).filter(([x, y]) => x === 6 || y === 6
        || near(x, y, 0, 0, 9) || near(x, y, QR_SIZE - 8, 0, 9) || near(x, y, 0, QR_SIZE - 8, 9)
        || near(x, y, QR_SIZE - 11, 0, 3) || near(x, y, QR_SIZE - 11, 3, 3) || near(x, y, 0, QR_SIZE - 11, 3) || near(x, y, 3, QR_SIZE - 11, 3)
        || alignment.some(([cx, cy]) => near(x, y, cx - 2, cy - 2, 5)));
      expect(touched).withContext(name).toEqual([]);
    }
  });

  it('plans the same shift every time', () => {
    for (const { name, code, next, plan } of shifts) expect(planShift(code, next)).withContext(name).toEqual(plan);
  });

  it('keeps every square inside the code all the way', () => {
    for (const { plan } of shifts) {
      for (let progress = 0; progress <= 1; progress += 0.1) {
        for (const [, x, y] of frame(plan, progress).matchAll(/M(-?[\d.]+) (-?[\d.]+)h/g)) {
          expect(Math.min(Number(x), Number(y))).toBeGreaterThanOrEqual(0);
          expect(Math.max(Number(x), Number(y))).toBeLessThanOrEqual(QR_SIZE - 1);
        }
      }
    }
  });
});
