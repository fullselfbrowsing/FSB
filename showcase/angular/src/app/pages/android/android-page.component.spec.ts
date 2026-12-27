import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { AndroidPageComponent } from './android-page.component';
import { QR_CODES, SHIFT_MS, codePath } from './qr-letters';

/* The QR code of the download, as the page runs it. Time stands still here: a test ends a
   rest by calling the timer, and moves through a shift by calling the next frame. */
describe('AndroidPageComponent, the QR code that shifts into letters', () => {
  const [PLAIN, F, S, B] = QR_CODES.map(codePath);
  /* How long the code rests. The page has other timers, none of this length. */
  const REST_MS = 1400;
  let fixture: ComponentFixture<AndroidPageComponent>;
  let timers: Map<number, { run: () => void; wait: number }>;
  let frames: Map<number, FrameRequestCallback>;

  async function open(media: { still?: boolean; wide?: boolean } = {}): Promise<HTMLElement> {
    const { still = false, wide = true } = media;
    timers = new Map();
    frames = new Map();
    let id = 0;
    spyOn(window, 'matchMedia').and.callFake((query: string) => {
      const matches = query.includes('reduced-motion') ? still : query.includes('min-width: 960px') ? wide : false;
      return { matches, media: query, addEventListener: () => undefined, removeEventListener: () => undefined } as unknown as MediaQueryList;
    });
    await TestBed.configureTestingModule({ imports: [AndroidPageComponent], providers: [provideRouter([])] }).compileComponents();
    fixture = TestBed.createComponent(AndroidPageComponent);
    spyOn(window.performance, 'now').and.returnValue(1000);
    spyOn(window, 'setTimeout').and.callFake(((run: () => void, wait = 0) => {
      timers.set((id += 1), { run, wait });
      return id;
    }) as typeof window.setTimeout);
    spyOn(window, 'clearTimeout').and.callFake((timer) => void timers.delete(timer as number));
    spyOn(window, 'requestAnimationFrame').and.callFake((run) => {
      frames.set((id += 1), run);
      return id;
    });
    spyOn(window, 'cancelAnimationFrame').and.callFake((frame) => void frames.delete(frame));
    fixture.detectChanges();
    TestBed.tick();
    return fixture.nativeElement.querySelector('.scan') as HTMLElement;
  }

  const drawn = (scan: HTMLElement): string[] => Array.from(scan.querySelectorAll('.moving path'), (path) => path.getAttribute('d') ?? '');
  const rests = (): number[] => [...timers].filter(([, { wait }]) => wait === REST_MS).map(([id]) => id);
  function endRest(): void {
    const [id, ...others] = rests();
    expect(others.length).toBe(0);
    const { run } = timers.get(id)!;
    timers.delete(id);
    run();
  }
  function frame(ms: number): void {
    const due = [...frames.values()];
    frames.clear();
    due.forEach((run) => run(1000 + ms));
  }

  it('goes from the plain code to F, S and B and back, at rest for twice as long as it moves', async () => {
    const scan = await open();
    expect(scan.querySelector('.still')?.getAttribute('d')).toBe(PLAIN);
    expect(scan.hasAttribute('data-moves')).toBeTrue();
    expect(drawn(scan)).toEqual([PLAIN, '']);
    expect(REST_MS).toBeGreaterThanOrEqual(SHIFT_MS * 2);
    for (const next of [F, S, B, PLAIN, F]) {
      expect(rests().length).toBe(1);
      endRest();
      frame(SHIFT_MS / 2);
      const [stay, move] = drawn(scan);
      expect(stay).not.toBe(next);
      expect(move).not.toBe('');
      expect(rests().length).withContext('no rest is counted down during a shift').toBe(0);
      frame(SHIFT_MS);
      expect(drawn(scan)).toEqual([next, '']);
    }
  });

  it('shows the plain code, at rest, under reduced motion', async () => {
    const scan = await open({ still: true });
    expect(scan.hasAttribute('data-moves')).toBeFalse();
    expect(scan.querySelector('.still')?.getAttribute('d')).toBe(PLAIN);
    expect(rests().length).toBe(0);
  });

  it('does not run where the code is not shown', async () => {
    await open({ wide: false });
    expect(rests().length).toBe(0);
  });

  it('settles on a whole code when the section leaves the view, and goes on when it is back', async () => {
    const scan = await open();
    endRest();
    frame(SHIFT_MS / 2);
    fixture.componentInstance.onPlane(1);
    expect(drawn(scan)).toEqual([PLAIN, '']);
    expect(rests().length).toBe(0);
    fixture.componentInstance.onPlane(0);
    endRest();
    frame(SHIFT_MS);
    expect(drawn(scan)).toEqual([F, '']);
  });

  it('leaves nothing running when the page is left', async () => {
    await open();
    fixture.destroy();
    expect(rests().length).toBe(0);
  });
});
