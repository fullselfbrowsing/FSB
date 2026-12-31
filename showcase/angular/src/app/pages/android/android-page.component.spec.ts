import { LOCALE_ID } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { AndroidPageComponent } from './android-page.component';
import { QR_CODES, REST_MS, SHIFT_MS, codePath } from './qr-letters';

/* The animations of the page's styles with this name. Angular puts a name of its own before it. */
const moving = (name: string): CSSAnimation[] =>
  document.getAnimations().filter((animation): animation is CSSAnimation => animation instanceof CSSAnimation && animation.animationName.endsWith(name));

let fixture: ComponentFixture<AndroidPageComponent>;
let timers: Map<number, { run: () => void; wait: number }>;
let frames: Map<number, FrameRequestCallback>;
let arrived: boolean;

/* Opens the page, and returns the part with the QR code. Time stands still from here on: a test ends a
   wait by calling its timer. `moves` stand in for what the styles do to the first phone as the page opens,
   and `sweep` for what they do to the second hand of its clock. `picture` is the arrival of the stills, and
   `clip` says whether the clips have arrived: both are there at once, unless a test says otherwise. */
async function open(media: { still?: boolean; wide?: boolean; oneStep?: boolean; moves?: Movement[]; sweep?: Movement[]; picture?: Promise<void>; clip?: boolean; language?: string } = {}): Promise<HTMLElement> {
  const { still = false, wide = true, oneStep = false, moves = [], sweep = [], picture = Promise.resolve(), clip = true, language = 'en' } = media;
  timers = new Map();
  frames = new Map();
  let id = 0;
  spyOn(window, 'matchMedia').and.callFake((query: string) => {
    const matches = query.includes('reduced-motion') ? still : query.includes('min-width: 960px') ? wide : query.includes('max-width: 639px') && oneStep;
    return { matches, media: query, addEventListener: () => undefined, removeEventListener: () => undefined } as unknown as MediaQueryList;
  });
  const movements: Record<string, Movement[]> = { twirl: moves, second: sweep };
  spyOn(Element.prototype, 'getAnimations').and.callFake(function (this: Element) {
    return (movements[this.classList[0]] ?? []) as unknown as Animation[];
  });
  spyOn(HTMLImageElement.prototype, 'decode').and.returnValue(picture);
  arrived = clip;
  spyOnProperty(HTMLMediaElement.prototype, 'duration').and.returnValue(10);
  spyOnProperty(HTMLMediaElement.prototype, 'buffered').and.callFake(() => ({ length: arrived ? 1 : 0, start: () => 0, end: () => 10 }));
  await TestBed.configureTestingModule({ imports: [AndroidPageComponent], providers: [provideRouter([]), { provide: LOCALE_ID, useValue: language }] }).compileComponents();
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

/* The whole of a clip has come after all. */
function arrive(clip: Element): void {
  arrived = true;
  clip.dispatchEvent(new Event('progress'));
}

/* The QR code of the download, as the page runs it. A test ends a rest by calling the timer,
   and moves through a shift by calling the next frame. */
describe('AndroidPageComponent, the QR code that shifts into letters', () => {
  const [F, S, B] = QR_CODES.map(codePath);

  const drawn = (scan: HTMLElement): string[] => Array.from(scan.querySelectorAll('.moving path'), (path) => path.getAttribute('d') ?? '');
  /* The page has other timers, none as long as the rest of the code. */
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

  it('goes from F to S to B and straight back to F, and rests longer than it moves', async () => {
    const scan = await open();
    expect(scan.querySelector('.still')?.getAttribute('d')).toBe(F);
    expect(scan.hasAttribute('data-moves')).toBeTrue();
    expect(drawn(scan)).toEqual([F, '', '']);
    // Decision 0078: a phone needs a letter that stands.
    expect(REST_MS).toBeGreaterThanOrEqual(800);
    expect(REST_MS).toBeGreaterThan(SHIFT_MS);
    for (const next of [S, B, F, S]) {
      expect(rests().length).toBe(1);
      endRest();
      frame(SHIFT_MS / 4);
      const [stay, resting, flying] = drawn(scan);
      expect(stay).not.toBe(next);
      expect(resting).not.toBe('');
      expect(flying).not.toBe('');
      expect(rests().length).withContext('no rest is counted down during a shift').toBe(0);
      frame(SHIFT_MS);
      expect(drawn(scan)).toEqual([next, '', '']);
    }
  });

  it('stands still on the F under reduced motion', async () => {
    const scan = await open({ still: true });
    expect(scan.hasAttribute('data-moves')).toBeFalse();
    expect(scan.querySelector('.still')?.getAttribute('d')).toBe(F);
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
    expect(drawn(scan)).toEqual([F, '', '']);
    expect(rests().length).toBe(0);
    fixture.componentInstance.onPlane(0);
    endRest();
    frame(SHIFT_MS);
    expect(drawn(scan)).toEqual([S, '', '']);
  });

  it('leaves nothing running when the page is left', async () => {
    await open();
    fixture.destroy();
    expect(rests().length).toBe(0);
  });
});

/* A movement as the styles give it to a part of the page: the zoom of the first phone, its turn, the second hand. */
class Movement {
  static readonly DELAY = 12_000;
  currentTime = 0;
  playState: AnimationPlayState = 'running';
  readonly pause = jasmine.createSpy('pause').and.callFake(() => void (this.playState = 'paused'));
  readonly play = jasmine.createSpy('play').and.callFake(() => void (this.playState = 'running'));
  readonly effect = { getTiming: () => ({ delay: Movement.DELAY }) };
  end!: () => void;
  cancel!: () => void;
  readonly finished = new Promise<void>((resolve, reject) => {
    this.end = () => {
      this.playState = 'finished';
      resolve();
    };
    this.cancel = () => reject(new DOMException('The user aborted a request.', 'AbortError'));
  });
}

describe('AndroidPageComponent, the first phone', () => {
  let play: jasmine.Spy;
  let zoom: Movement;
  let turn: Movement;

  beforeEach(() => {
    play = spyOn(HTMLMediaElement.prototype, 'play').and.resolveTo();
    zoom = new Movement();
    turn = new Movement();
  });

  const clip = (): HTMLVideoElement => fixture.nativeElement.querySelector('.hero video');
  /* The page waits for both movements, and so does this, after it. */
  const over = (): Promise<unknown> => Promise.allSettled([zoom.finished, turn.finished]);
  function inPlace(): boolean {
    TestBed.tick();
    return fixture.nativeElement.querySelector('.twirl').classList.contains('is-in');
  }
  /* The page has other timers, all of them longer or shorter than this one. */
  const setsOff = (): (() => void)[] => [...timers.values()].filter(({ wait }) => wait === 250).map(({ run }) => run);
  /* Whether there is something on its screen, instead of the letters. */
  function lit(): boolean {
    TestBed.tick();
    return fixture.nativeElement.querySelector('.hero').classList.contains('is-lit');
  }

  it('sets off once the page is there, and its clip waits until it has landed', async () => {
    await open({ moves: [zoom, turn] });
    expect(clip().src).toContain('/assets/android/home-');
    expect(clip().preload).toBe('auto');
    expect(setsOff().length).toBe(1);
    setsOff()[0]();
    expect([zoom.currentTime, turn.currentTime]).toEqual([Movement.DELAY, Movement.DELAY]);
    expect(zoom.play).withContext('the styles stay in charge').not.toHaveBeenCalled();
    zoom.end();
    await zoom.finished;
    expect(inPlace()).toBeFalse();
    expect(play).not.toHaveBeenCalled();
    turn.end();
    await over();
    expect(inPlace()).toBeTrue();
    expect(play).toHaveBeenCalledTimes(1);
    expect(play.calls.mostRecent().object).toBe(clip());
  });

  // A picture that never comes must not keep the phone away.
  for (const comes of [true, false]) {
    it(`stays away, behind the letters, until its picture ${comes ? 'has come' : 'has failed'}`, async () => {
      let end!: () => void;
      const picture = new Promise<void>((resolve, reject) => (end = comes ? resolve : () => reject(new DOMException('', 'EncodingError'))));
      await open({ moves: [zoom, turn], picture });
      expect(setsOff().length).toBe(0);
      expect(lit()).toBeFalse();
      end();
      await Promise.allSettled([picture]);
      expect(lit()).withContext('the letters go before it sets off').toBeTrue();
      expect(setsOff().length).toBe(1);
    });
  }

  it('is in its place at once where the styles do not move it', async () => {
    await open();
    expect(setsOff().length).toBe(0);
    expect(inPlace()).toBeTrue();
    expect(play).toHaveBeenCalledTimes(1);
  });

  const states = (): string[] => [zoom.playState, turn.playState];

  it('waits for someone to see it, and holds its time still until then', async () => {
    const hidden = spyOnProperty(document, 'hidden').and.returnValue(true);
    await open({ moves: [zoom, turn] });
    expect(setsOff().length).toBe(0);
    expect(states()).toEqual(['paused', 'paused']);
    hidden.and.returnValue(false);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(setsOff().length).toBe(1);
    expect(states()).toEqual(['running', 'running']);
  });

  it('goes on where it was after a look at another tab, and repeats nothing', async () => {
    const hidden = spyOnProperty(document, 'hidden').and.returnValue(false);
    await open({ moves: [zoom, turn] });
    zoom.end();
    for (const away of [true, false]) {
      hidden.and.returnValue(away);
      document.dispatchEvent(new Event('visibilitychange'));
      expect(states()).toEqual(['finished', away ? 'paused' : 'running']);
    }
    turn.end();
    await over();
    expect(inPlace()).toBeTrue();
    hidden.and.returnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(states()).toEqual(['finished', 'finished']);
  });

  it('does not start again when a wider window has ended it early', async () => {
    await open({ moves: [zoom, turn] });
    const [setOff] = setsOff();
    zoom.cancel();
    turn.cancel();
    await over();
    expect(inPlace()).toBeTrue();
    expect(play).toHaveBeenCalledTimes(1);
    setOff();
    expect([zoom.currentTime, turn.currentTime]).toEqual([0, 0]);
  });

  it('has letters on a dark screen, and no pause button, until its clip can run', async () => {
    await open({ clip: false });
    const part = (name: string): HTMLElement => fixture.nativeElement.querySelector(`.hero ${name}`);
    const covered = (): string[] => ['.unlit', '.wait'].map((name) => `${getComputedStyle(part(name)).visibility} ${getComputedStyle(part(name)).opacity}`);
    expect(lit()).toBeFalse();
    expect(covered()).toEqual(['visible 1', 'visible 1']);
    expect(part('.pause').hidden).toBeTrue();
    arrive(clip());
    await play.calls.mostRecent().returnValue;
    expect(lit()).toBeTrue();
    expect(part('.pause').hidden).toBeFalse();
    document.getAnimations().filter((animation) => animation instanceof CSSTransition).forEach((fade) => fade.finish());
    expect(covered()).toEqual(['hidden 0', 'hidden 0']);
  });

  it('lets the pause button take a click, although it is turned away', async () => {
    await open();
    inPlace();
    const button = fixture.nativeElement.querySelector('.hero .pause') as HTMLElement;
    button.scrollIntoView({ block: 'center' });
    const { left, top, width, height } = button.getBoundingClientRect();
    const hit = document.elementFromPoint(left + width / 2, top + height / 2);
    expect(hit?.closest('.pause')).withContext(`${hit?.tagName} takes it`).toBe(button);
  });

  it('is lit by the styles alone if the script never comes', async () => {
    await open({ clip: false });
    const cover = (name: string): string => getComputedStyle(fixture.nativeElement.querySelector(`.hero ${name}`)).opacity;
    expect([cover('.unlit'), cover('.wait')]).toEqual(['1', '1']);
    moving('androidLight').forEach((light) => light.finish());
    expect([cover('.unlit'), cover('.wait')]).toEqual(['0', '0']);
  });

  it('shows its picture under reduced motion, and does not start its clip', async () => {
    await open({ still: true });
    expect(inPlace()).toBeTrue();
    expect(lit()).toBeTrue();
    expect(play).not.toHaveBeenCalled();
  });
});

describe('AndroidPageComponent, the first phone in a window as narrow as a phone', () => {
  /* The tests run in a frame. The styles ask how wide it is, so it gets the size of a phone here. */
  const frame = window.frameElement as HTMLElement;
  let before: string;
  let button: HTMLElement;

  beforeEach(async () => {
    before = frame.style.cssText;
    frame.style.cssText += '; height: 700px; width: 390px;';
    spyOn(HTMLMediaElement.prototype, 'play').and.resolveTo();
    await open({ wide: false });
    TestBed.tick();
    button = fixture.nativeElement.querySelector('.hero .pause');
    expect(window.innerWidth).toBe(390);
  });

  afterEach(() => void (frame.style.cssText = before));

  it('comes in as its screen lights, by the styles alone, if the script never comes', () => {
    fixture.nativeElement.querySelector('.twirl').classList.remove('is-in');
    const starts = (name: string): unknown[] => moving(name).map((animation) => animation.effect!.getTiming().delay);
    expect([...starts('androidZoom'), ...starts('androidTurn')]).toEqual([Movement.DELAY, Movement.DELAY]);
    fixture.nativeElement.querySelector('.hero').classList.remove('is-lit');
    expect(starts('androidLight')).toEqual([Movement.DELAY, Movement.DELAY]);
  });

  // With less motion the phone is there from the start.
  it('has the letters on its screen, not behind it', () => {
    fixture.nativeElement.querySelector('.hero').classList.remove('is-lit');
    const pixel = fixture.nativeElement.querySelector('.hero .pixel-loader-dot') as HTMLElement;
    document.getAnimations().filter((animation) => animation instanceof CSSTransition).forEach((fade) => fade.finish());
    pixel.style.pointerEvents = 'auto';
    const { left, top, width, height } = pixel.getBoundingClientRect();
    expect(document.elementFromPoint(left + width / 2, top + height / 2)).toBe(pixel);
  });

  /* A mask hides the rest of the phone. Chrome takes no taps there, but Safari does, behind the name and the links. */
  it('is its pause button as far down as it shows, and no further', () => {
    const { left, width, bottom } = button.getBoundingClientRect();
    const face = fixture.nativeElement.querySelector('.hero .face') as HTMLElement;
    const words = fixture.nativeElement.querySelector('.words').getBoundingClientRect() as DOMRect;
    expect(bottom).toBeLessThan(words.top);
    expect(button.offsetWidth).toBe(face.clientWidth);
    expect(document.elementFromPoint(left + width / 2, words.top - 30)?.closest('.pause')).toBe(button);
  });

  it('shows the focus on its disc, because the screen clips an outline of the button', () => {
    fixture.componentInstance.toggleFilm('home');
    TestBed.tick();
    expect(button.classList).toContain('is-paused');
    const ring = (): string => getComputedStyle(button, '::before').outlineStyle;
    expect(ring()).toBe('none');
    button.focus();
    expect(button.matches(':focus-visible')).toBeTrue();
    expect(ring()).toBe('solid');
  });
});

describe('AndroidPageComponent, the second phone', () => {
  it('counts its wait, and begins its letters with F, from the moment its section comes into view', async () => {
    spyOn(HTMLMediaElement.prototype, 'play').and.resolveTo();
    await open({ clip: false });
    const phone = fixture.nativeElement.querySelector('.guide') as HTMLElement;
    const section = phone.closest('.fsb-depth-layer')!;
    const inPhone = (name: string): CSSAnimation[] => moving(name).filter(({ effect }) => phone.contains((effect as KeyframeEffect).target));
    expect(section.hasAttribute('inert')).withContext('the stage keeps it from being used while it is away').toBeTrue();
    for (let visit = 0; visit < 2; visit += 1) {
      expect([...inPhone('androidLight'), ...inPhone('androidWait'), ...inPhone('pixel-1')]).toEqual([]);
      section.removeAttribute('inert');
      const [cover, letters] = inPhone('androidLight');
      const [appear] = inPhone('androidWait');
      const [pixel] = inPhone('pixel-1');
      expect([cover, letters, appear, pixel].map(({ currentTime }) => Number(currentTime))).toEqual([0, 0, 0, 0]);
      expect(pixel.effect!.getTiming().delay).withContext('no letter goes by unseen').toBe(appear.effect!.getTiming().delay);
      [cover, letters, appear, pixel].forEach((animation) => (animation.currentTime = 5000));
      section.setAttribute('inert', '');
    }
  });
});

describe('AndroidPageComponent, the second hand of the clock', () => {
  it('shows the second of now, also when its section or the tab comes back', async () => {
    const now = spyOn(Date, 'now').and.returnValue(2 * 60_000 + 7_000);
    const hand = new Movement();
    await open({ sweep: [hand] });
    expect(hand.currentTime).toBe(7_000);
    fixture.componentInstance.onPlane(1);
    now.and.returnValue(5 * 60_000 + 41_000);
    expect(hand.currentTime).toBe(7_000);
    fixture.componentInstance.onPlane(0);
    expect(hand.currentTime).toBe(41_000);
    now.and.returnValue(6 * 60_000 + 12_000);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(hand.currentTime).toBe(12_000);
  });
});

describe('AndroidPageComponent, the language of the phones', () => {
  // The dark clips are expected below. Another test may have left a light computer's theme on the page.
  beforeEach(() => document.documentElement.removeAttribute('data-theme'));
  afterEach(() => document.documentElement.removeAttribute('dir'));

  const part = (selector: string): HTMLElement => fixture.nativeElement.querySelector(selector);
  const shown = (): (string | null)[] => Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('.face picture > *'), (el) => el.getAttribute(el.tagName === 'IMG' ? 'src' : 'srcset'));
  const stills = (folder: string): string[] => ['home', 'onboarding'].flatMap((name) => ['light', 'dark'].map((theme) => `${folder}${name}-${theme}.webp`));

  for (const [language, spoken, folder] of [['de', 'de', '/assets/android/de/'], ['en', 'en', '/assets/android/'], ['xx', 'en', '/assets/android/']]) {
    it(`is the page's own, or English where it has no clips (${language})`, async () => {
      spyOn(HTMLMediaElement.prototype, 'play').and.resolveTo();
      await open({ language });
      expect(shown()).toEqual(stills(folder));
      expect(new URL((part('.hero video') as HTMLVideoElement).src).pathname).toBe(`${folder}home-dark.mp4`);
      expect(part('[data-now="day"]').textContent).toBe(new Intl.DateTimeFormat(spoken, { weekday: 'long' }).format(new Date()));
    });
  }

  /* The phone in the Hebrew and Arabic clips is mirrored: calendar on the right, clock on the left. */
  for (const [dir, calendar, clock] of [['ltr', 'left', 'right'], ['rtl', 'right', 'left']]) {
    it(`has the date on its calendar and the hands on its clock (${dir})`, async () => {
      document.documentElement.dir = dir;
      await open();
      const middle = (el: Element): number => el.getBoundingClientRect().left + el.getBoundingClientRect().width / 2;
      const side = (selector: string): string => (middle(part(selector)) < middle(part('.hero .screen')) ? 'left' : 'right');
      expect([side('.now .day'), side('.now b'), side('.hands')]).toEqual([calendar, calendar, clock]);
      expect([side('.hero [data-now="time"]'), side('.hero .cell')]).toEqual([calendar, clock]);
    });
  }
});

describe('AndroidPageComponent, the words about Google Play', () => {
  it('open the note from the sentence and from the short line of a phone', async () => {
    await open();
    const show = spyOn(HTMLDialogElement.prototype, 'showModal');
    for (const [index, name] of ['.play', '.more'].entries()) {
      const words = fixture.nativeElement.querySelector(`.note ${name}`) as HTMLButtonElement;
      expect(words.textContent).toContain('Google Play');
      words.click();
      expect(show).toHaveBeenCalledTimes(index + 1);
    }
  });
});

describe('AndroidPageComponent, the steps', () => {
  afterEach(() => document.documentElement.removeAttribute('dir'));

  it('do not move on, one at a time, before the clip they belong to has started', async () => {
    const play = spyOn(HTMLMediaElement.prototype, 'play').and.resolveTo();
    await open({ wide: false, oneStep: true, clip: false });
    const page = fixture.componentInstance;
    let now = 1000;
    const watch = (seconds: number): void => {
      for (const end = now + seconds * 1000; now < end; ) {
        now += 100;
        const due = [...frames.values()];
        frames.clear();
        due.forEach((run) => run(now));
      }
    };
    page.onPlane(1);
    await play.calls.mostRecent().returnValue;
    watch(10);
    expect(page.step()).toBe(0);
    arrive(fixture.nativeElement.querySelector('.guide video'));
    await play.calls.mostRecent().returnValue;
    watch(3.5);
    expect(page.step()).toBe(0);
    watch(0.5);
    expect(page.step()).toBe(1);
  });

  for (const [dir, next, before] of [['ltr', '1', '-1'], ['rtl', '-1', '1']]) {
    it(`come from where the language reads on to (${dir})`, async () => {
      document.documentElement.dir = dir;
      await open();
      const page = fixture.componentInstance;
      const from = (): string => (fixture.nativeElement.querySelector('.steps') as HTMLElement).style.getPropertyValue('--from');
      page.pickStep(2);
      expect(from()).toBe(next);
      page.pickStep(1);
      expect(from()).toBe(before);
    });
  }
});
