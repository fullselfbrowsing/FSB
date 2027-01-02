import { Film, FilmOptions, PATIENCE_MS, createFilm } from './film';

/* One clip on its phone, without a network: the test decides how much of the clip has loaded, whether the browser
   may start it, and when time passes. */
describe('createFilm', () => {
  let host: HTMLElement;
  let video: HTMLVideoElement;
  let film: Film;
  let play: jasmine.Spy<() => Promise<void>>;
  let lit: jasmine.Spy;
  let paused: jasmine.Spy;
  let loads: string[];
  let source: string;
  let inView: boolean;
  let waits: boolean;
  let now: number;
  let timers: Map<number, { run: () => void; wait: number }>;

  const media = (values: { buffered?: unknown; duration?: number; error?: unknown }): void => {
    for (const [name, value] of Object.entries(values)) Object.defineProperty(video, name, { configurable: true, value });
  };
  /* These pieces of the clip have arrived, from and to a second of it. The whole of it runs for ten. */
  const pieces = (...list: [number, number][]): void =>
    media({ buffered: { length: list.length, start: (i: number) => list[i][0], end: (i: number) => list[i][1] } });
  /* This share of the clip has arrived, from its start. */
  const arrived = (share: number): void => pieces(...(share ? [[0, share * 10] as [number, number]] : []));

  function open(options: Partial<FilmOptions> = {}): void {
    film = createFilm(video, { source: () => source, inView: () => inView, waits: () => waits, onPausedChange: paused, onLit: lit, playing: true, ...options });
    film.sync();
  }

  beforeEach(() => {
    host = document.createElement('div');
    host.innerHTML = '<div><picture><img alt=""></picture><video></video><span class="unlit"></span><button class="pause"></button></div>';
    document.body.appendChild(host);
    video = host.querySelector('video')!;
    // What the browser does with these is not under test. Only the calls count.
    let running = false;
    Object.defineProperty(video, 'paused', { configurable: true, get: () => !running });
    play = spyOn(video, 'play').and.callFake(async () => void (running = true));
    spyOn(video, 'pause').and.callFake(() => void (running = false));
    loads = [];
    Object.defineProperty(video, 'src', { configurable: true, set: (value: string) => void loads.push(value) });
    media({ duration: 10, error: null });
    arrived(0);
    now = 0;
    spyOn(window.performance, 'now').and.callFake(() => now);
    spyOn(host.querySelector('img')!, 'decode').and.resolveTo();
    lit = jasmine.createSpy('onLit');
    paused = jasmine.createSpy('onPausedChange');
    source = '/dark.mp4';
    inView = true;
    waits = false;
    timers = new Map();
    let id = 0;
    spyOn(window, 'setTimeout').and.callFake(((run: () => void, wait = 0) => {
      timers.set((id += 1), { run, wait });
      return id;
    }) as typeof window.setTimeout);
    spyOn(window, 'clearTimeout').and.callFake((timer) => void timers.delete(timer as number));
  });

  afterEach(() => {
    film.destroy();
    host.remove();
  });

  /* Lets the answers of play() and decode() be taken in. */
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 5; i += 1) await Promise.resolve();
  };
  const outOfPatience = (): void => [...timers.values()].forEach(({ run }) => run());
  const says = (type: string): boolean => video.dispatchEvent(new Event(type));
  const refusal = (name: string): Promise<never> => Promise.reject(new DOMException('no', name));

  it('starts at once, and lights the screen, when there is enough of the clip', async () => {
    arrived(1);
    open();
    expect([loads, video.preload]).toEqual([['/dark.mp4'], 'auto']);
    await settle();
    expect(play).toHaveBeenCalledTimes(1);
    expect([video.paused, film.started]).toEqual([false, true]);
    expect(lit).toHaveBeenCalledTimes(1);
  });

  // Chrome stops loading a clip 15 seconds into a pause, and says so with `suspend`.
  for (const [when, happens] of [
    ['there is enough of it', (): void => { arrived(1); says('progress'); }],
    ['the browser stops loading it', (): void => void says('suspend')],
  ] as const) {
    it(`holds the clip on its first frame, in the dark, until ${when}`, async () => {
      open();
      await settle();
      expect([video.paused, film.started]).toEqual([true, false]);
      expect(lit).not.toHaveBeenCalled();
      film.sync();
      await settle();
      expect(play).withContext('a change on the page does not start it early').toHaveBeenCalledTimes(1);
      now = 2000;
      arrived(0.1);
      says('progress');
      says('canplaythrough');
      await settle();
      expect(play).withContext('nor does a little more of it, or a browser that takes this for enough').toHaveBeenCalledTimes(1);
      happens();
      await settle();
      expect(play).toHaveBeenCalledTimes(2);
      expect([video.paused, film.started]).toEqual([false, true]);
      expect(lit).toHaveBeenCalledTimes(1);
      expect(paused).withContext('for the reader it was never paused').not.toHaveBeenCalled();
    });
  }

  // A fifth of the clip in two seconds: the rest takes eight, four fifths of the ten it runs. Played faster, it runs for less.
  for (const [share, rate, starts] of [[0.2, 1, true], [0.19, 1, false], [0.2, 1.25, false], [0.24, 1.25, true]] as const) {
    it(`${starts ? 'starts' : 'holds'} a clip of which ${share * 100}% came in two seconds, at ${rate} times its speed`, async () => {
      now = 5000;
      video.playbackRate = rate;
      open();
      now = 7000;
      arrived(share);
      await settle();
      expect([film.started, video.paused]).toEqual([starts, !starts]);
    });
  }

  // A step picked during the wait: the clip stands at its sixth second and arrives from there on. It runs for four more.
  it('counts from the moment the clip stands at, when that was moved ahead during the wait', async () => {
    open();
    await settle();
    now = 2000;
    arrived(0.1);
    says('progress');
    video.currentTime = 6;
    film.sync();
    now = 6000;
    pieces([0, 1], [6, 7]);
    says('progress');
    await settle();
    expect(film.started).withContext('two seconds of it in six: three more take nine').toBeFalse();
    now = 9000;
    pieces([0, 1], [6, 8.5]);
    says('progress');
    await settle();
    expect(film.started).withContext('three and a half in nine: what is left takes longer than the clip runs').toBeFalse();
    now = 10000;
    pieces([0, 1], [6, 9]);
    says('progress');
    await settle();
    expect([film.started, video.paused]).withContext('four in ten: the last second takes two and a half').toEqual([true, false]);
  });

  it('shows the still when the clip takes too long, and starts the clip on it later', async () => {
    open();
    await settle();
    expect([...timers.values()].map(({ wait }) => wait)).toEqual([PATIENCE_MS]);
    outOfPatience();
    expect(lit).withContext('the still may not be there yet either').not.toHaveBeenCalled();
    await settle();
    expect(lit).toHaveBeenCalledTimes(1);
    expect(film.started).toBeFalse();
    arrived(1);
    says('progress');
    await settle();
    expect([video.paused, film.started]).toEqual([false, true]);
    expect(lit).toHaveBeenCalledTimes(1);
  });

  it('takes the time the screen was dark before the script came off its patience', () => {
    const unlit = host.querySelector('.unlit')!;
    const clock = spyOn(unlit, 'getAnimations').and.returnValue([{ currentTime: 2000 }] as unknown as Animation[]);
    open();
    expect([...timers.values()].map(({ wait }) => wait)).toEqual([PATIENCE_MS - 2000]);
    film.destroy();
    clock.and.returnValue([{ currentTime: 8000 }] as unknown as Animation[]);
    open();
    expect([...timers.values()].map(({ wait }) => wait)).toEqual([0]);
  });

  it('shows the still when the browser refuses to start the clip, and starts it with the next tap', async () => {
    play.and.callFake(() => refusal('NotAllowedError'));
    open();
    await settle();
    expect(paused.calls.allArgs()).toEqual([[true]]);
    expect(lit).toHaveBeenCalledTimes(1);
    play.and.resolveTo();
    document.body.click();
    await settle();
    expect(paused.calls.mostRecent().args).toEqual([false]);
    expect(play).toHaveBeenCalledTimes(2);
    expect(film.started).withContext('it plays with what there is of it').toBeTrue();
  });

  it('does not take a start that was cut short for a refusal', async () => {
    play.and.callFake(() => refusal('AbortError'));
    open();
    await settle();
    expect(paused).not.toHaveBeenCalled();
    expect(lit).not.toHaveBeenCalled();
  });

  it('fetches a clip that did not arrive again when someone presses play', async () => {
    open();
    media({ error: { code: 2 } });
    says('error');
    await settle();
    expect(film.wanted).toBeFalse();
    expect(lit).toHaveBeenCalledTimes(1);
    expect(loads).toEqual(['/dark.mp4']);
    media({ error: null });
    film.toggle();
    await settle();
    expect(loads).toEqual(['/dark.mp4', '/dark.mp4']);
    expect([film.wanted, video.paused]).toEqual([true, false]);
  });

  it('starts at once when someone presses play, with what there is of the clip', async () => {
    open();
    await settle();
    film.toggle();
    expect([film.wanted, video.paused]).toEqual([false, true]);
    film.toggle();
    await settle();
    expect([film.wanted, video.paused, film.started]).toEqual([true, false, true]);
  });

  it('shows the still, and loads nothing, where a clip should not start by itself', async () => {
    open({ playing: false });
    await settle();
    expect(lit).toHaveBeenCalledTimes(1);
    expect(loads).toEqual([]);
    expect(play).not.toHaveBeenCalled();
    film.toggle();
    await settle();
    expect([loads, video.paused]).toEqual([['/dark.mp4'], false]);
  });

  it('loads while its phone is on the way in, and has all its patience left when the phone is there', async () => {
    waits = true;
    open();
    await settle();
    expect(loads).toEqual(['/dark.mp4']);
    expect(play).not.toHaveBeenCalled();
    expect(timers.size).toBe(0);
    waits = false;
    film.sync();
    expect(play).toHaveBeenCalledTimes(1);
    expect(timers.size).toBe(1);
  });

  it('loads nothing out of view, and stops when its section leaves the view', async () => {
    arrived(1);
    inView = false;
    open();
    await settle();
    expect([loads, lit.calls.count()]).toEqual([[], 0]);
    inView = true;
    film.sync();
    await settle();
    expect(video.paused).toBeFalse();
    inView = false;
    film.sync();
    expect(video.paused).toBeTrue();
  });

  it('goes on at the same moment, without a wait, when the theme changes', async () => {
    arrived(1);
    open();
    await settle();
    video.currentTime = 4;
    arrived(0);
    source = '/light.mp4';
    film.sync();
    video.currentTime = 0;
    says('loadedmetadata');
    await settle();
    expect(loads).toEqual(['/dark.mp4', '/light.mp4']);
    expect([video.currentTime, video.paused]).toEqual([4, false]);
  });

  it('starts over with the clip of the other theme when the theme changes during the wait', async () => {
    open();
    await settle();
    source = '/light.mp4';
    film.sync();
    expect(loads).toEqual(['/dark.mp4', '/light.mp4']);
    // An iPhone loads hardly anything of the new clip before this.
    expect(play).toHaveBeenCalledTimes(2);
    await settle();
    expect([video.paused, film.started]).toEqual([true, false]);
  });

  it('leaves nothing running', async () => {
    open();
    await settle();
    film.destroy();
    expect(timers.size).toBe(0);
    arrived(1);
    for (const type of ['progress', 'suspend', 'error']) says(type);
    document.body.click();
    await settle();
    expect(play).toHaveBeenCalledTimes(1);
    expect(paused).not.toHaveBeenCalled();
    expect(lit).not.toHaveBeenCalled();
  });
});
