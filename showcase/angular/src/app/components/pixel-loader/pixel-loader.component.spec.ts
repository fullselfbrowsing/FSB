import { ComponentFixture, TestBed } from '@angular/core/testing';

import { PixelLoaderComponent } from './pixel-loader.component';
import SEQUENCE from './pixel-sequence.json';

/* The styles draw the letters, and repeat the letters and times of pixel-sequence.json. This compares the two.
   The README draws its letters from that file (scripts/build-readme-art.mjs). */
describe('PixelLoaderComponent', () => {
  const { letters, revealMs, holdMs, exitMs, blankMs, stagger } = SEQUENCE;
  const TURN_MS = revealMs + holdMs + exitMs + blankMs;
  const FAINT = 0.13;
  /* Where each sweep goes, as rows and columns: down, right, up, left, and then the four diagonals. */
  const SWEEPS = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [1, -1], [-1, -1], [-1, 1]];

  let fixture: ComponentFixture<PixelLoaderComponent>;
  let dots: HTMLElement[];

  beforeEach(() => {
    fixture = TestBed.createComponent(PixelLoaderComponent);
    fixture.detectChanges();
    dots = Array.from(fixture.nativeElement.querySelectorAll('.pixel-loader-dot'));
  });

  const opacity = (dot: HTMLElement): number => Number(getComputedStyle(dot).opacity);
  const shape = (): string[] =>
    dots.map((dot) => (opacity(dot) === 1 ? '#' : '.')).join('').match(/.{3}/g)!;

  function seek(ms: number): void {
    for (const animation of dots.flatMap((dot) => dot.getAnimations())) {
      animation.pause();
      animation.currentTime = ms;
    }
  }

  /* How bright a pixel is at a moment of its turn, from 0 to 1. */
  function brightness(turn: number, index: number, ms: number): number {
    const [row, col] = [Math.floor(index / 3), index % 3];
    if (letters[turn % letters.length][row][col] !== '#') return 0;
    const [down, right] = SWEEPS[turn % SWEEPS.length];
    const along = ((row / 2 - 1) * down + (col - 1) * right) / (Math.abs(down) + Math.abs(right));
    const late = ((along + 1) / 2) * stagger;
    const smooth = (share: number): number => {
      const x = Math.min(1, Math.max(0, (share - late) / (1 - stagger)));
      return x * x * (3 - 2 * x);
    };
    return smooth(ms / revealMs) * (1 - smooth((ms - revealMs - holdMs) / exitMs));
  }

  it('spells F, S and B, each swept in from another side, until all eight sides have had each letter', () => {
    const turns = letters.length * SWEEPS.length;
    expect(dots[0].getAnimations()[0].effect!.getTiming().duration).toBe(turns * TURN_MS);
    const moments = [0.2, 0.5, 0.8].flatMap((share) => [share * revealMs, revealMs + holdMs + share * exitMs]);
    const wrong: string[] = [];
    for (let turn = 0; turn < turns; turn += 1) {
      seek(turn * TURN_MS + revealMs + holdMs / 2);
      expect(shape()).withContext(`turn ${turn}`).toEqual(letters[turn % letters.length]);
      for (const ms of [...moments, TURN_MS - blankMs / 2]) {
        seek(turn * TURN_MS + ms);
        dots.forEach((dot, index) => {
          const expected = FAINT + (1 - FAINT) * brightness(turn, index, ms);
          if (Math.abs(opacity(dot) - expected) > 0.02) wrong.push(`turn ${turn}, ${ms} ms, pixel ${index + 1}: ${opacity(dot)}, not ${expected}`);
        });
      }
    }
    expect(wrong).toEqual([]);
  });

  it('stands still on a lit F for people who asked for less motion', () => {
    const rules = Array.from(document.styleSheets)
      .flatMap((sheet) => Array.from(sheet.cssRules))
      .filter((rule): rule is CSSMediaRule => rule instanceof CSSMediaRule && rule.cssText.includes('.pixel-loader-dot'));
    expect(rules.map((rule) => rule.conditionText)).toEqual(['(prefers-reduced-motion: reduce)']);
    expect(dots.flatMap((dot) => dot.getAnimations()).length).toBeGreaterThan(0);
    // The test cannot ask for less motion, so the rules for it apply to everyone meanwhile.
    rules[0].media.mediaText = 'all';
    expect(dots.flatMap((dot) => dot.getAnimations())).toEqual([]);
    expect(shape()).toEqual(letters[0]);
    rules[0].media.mediaText = '(prefers-reduced-motion: reduce)';
  });

  it('starts later, and rests, when the page around it says so', () => {
    const [first] = dots[0].getAnimations();
    expect([first.effect!.getTiming().delay, first.playState]).toEqual([0, 'running']);
    fixture.nativeElement.style.setProperty('--pixels-delay', '1s');
    fixture.nativeElement.style.setProperty('--pixels', 'paused');
    expect([first.effect!.getTiming().delay, first.playState]).toEqual([1000, 'paused']);
  });

  it('does not mirror the letters on a right-to-left page', () => {
    fixture.nativeElement.dir = 'rtl';
    const [left, , right] = dots.map((dot) => dot.getBoundingClientRect().left);
    expect(left).toBeLessThan(right);
  });

  it('takes the colour, size, shape and ground it is given', () => {
    fixture.componentRef.setInput('accent', 'rgb(1, 2, 3)');
    fixture.componentRef.setInput('size', 18);
    fixture.componentRef.setInput('dotShape', 'circle');
    fixture.componentRef.setInput('theme', 'dark');
    fixture.detectChanges();
    const { width, height } = fixture.nativeElement.querySelector('.pixel-loader').getBoundingClientRect() as DOMRect;
    expect([width, height].map((side) => Math.round(side * 10) / 10)).toEqual([12.6, 21.6]);
    const { backgroundColor, borderRadius } = getComputedStyle(dots[0]);
    expect([backgroundColor, borderRadius]).toEqual(['rgb(1, 2, 3)', '50%']);
    seek(TURN_MS - blankMs / 2);
    expect(dots.map(opacity)).toEqual(dots.map(() => 0.18));
  });
});
