/* A clip on one of the page's phones, and the moment its screen lights up.

   A screen is dark, with the pixel letters on it, until its clip can run. When that takes too long, or when the
   clip may not start by itself, the picture under it stands in. The styles draw both states (.unlit, .is-lit).

   The picture follows the theme by itself. The video's own poster is one clear pixel: Android's WebView, the browser
   inside apps, covers a video that has no poster with a grey play button until the clip has a frame.

   A browser may refuse to start a clip by itself (an iPhone in Low Power Mode does). Then the clip counts as paused,
   and the next tap anywhere on the page starts it. */

import ANDROID_CLIPS from '../../core/android/android-clips.json';

/** How long a screen stays dark for the sake of its clip, in milliseconds. */
export const PATIENCE_MS = 3000;

/** A clip starts once the rest of it will arrive in this share of the time it runs. */
const SHARE = 0.8;

/** The clips a page shows, and the language their phones speak: its own, or English while it has none
    (scripts/build-android-clips.mjs records them). */
export function clipsFor(locale: string): { readonly language: string; readonly folder: string } {
  const language = ANDROID_CLIPS.languages.includes(locale) ? locale : 'en';
  return { language, folder: `/assets/android/${language === 'en' ? '' : `${language}/`}` };
}

export interface FilmOptions {
  /** Address of the clip in the theme the page shows now. */
  source(): string;
  /** The plane with this phone is in view and the page is visible. */
  inView(): boolean;
  /** The phone is still on its way in: its clip may load, but not play yet. */
  waits?(): boolean;
  /** Seconds into the clip, for every frame drawn. */
  onFrame?(seconds: number): void;
  onPausedChange(paused: boolean): void;
  /** Once: the clip runs, or its picture stands in for it. */
  onLit(): void;
  playing: boolean;
}

export interface Film {
  readonly video: HTMLVideoElement;
  /** The picture under the clip. */
  readonly still: HTMLImageElement;
  readonly wanted: boolean;
  /** The clip has run, or someone pressed play or pause. From then on nothing holds it back. */
  readonly started: boolean;
  /** Plays or pauses, after a change of plane, theme or page visibility, and when its phone has landed. */
  sync(): void;
  toggle(): void;
  destroy(): void;
}

type FrameVideo = HTMLVideoElement & {
  requestVideoFrameCallback?(callback: (now: number, meta: { mediaTime: number }) => void): number;
  cancelVideoFrameCallback?(handle: number): void;
};

export function createFilm(video: HTMLVideoElement, options: FilmOptions): Film {
  const doc = video.ownerDocument;
  const win = doc.defaultView!;
  const face = video.parentElement!;
  const still = face.querySelector('img')!;
  const frames = video as FrameVideo;
  let wanted = options.playing;
  let refused = false;
  let started = false;
  /* The clip could start, and waits on its first frame until there is enough of it to go on. */
  let held = false;
  let lit = false;
  let patience = 0;
  let source = '';
  /* When the clip began to load. */
  let since = 0;
  let frame = 0;
  let alive = true;

  function setWanted(next: boolean): void {
    wanted = next;
    options.onPausedChange(!next);
  }

  function light(): void {
    if (lit || !alive) return;
    lit = true;
    win.clearTimeout(patience);
    options.onLit();
  }

  function lightStill(): void {
    if (!lit) still.decode().then(light, light);
  }

  /* How long the screen has been dark in front of the reader. The styles keep that time, because they light the
     screen themselves if this script never comes. */
  function darkFor(): number {
    return Number(face.querySelector('.unlit')?.getAnimations?.()[0]?.currentTime ?? 0);
  }

  function sync(): void {
    if (!alive) return;
    if (!options.inView()) {
      video.pause();
      return;
    }
    const waits = !!options.waits?.();
    if (!wanted) {
      video.pause();
      if (!waits) lightStill();
      return;
    }
    if (options.source() !== source) load();
    if (waits || held) return;
    if (!lit && !patience) patience = win.setTimeout(lightStill, Math.max(0, PATIENCE_MS - darkFor()));
    video.play()?.then(running, refuse);
  }

  function load(): void {
    // The same moment of the other theme's clip, when the theme changes under it.
    const at = source ? video.currentTime : 0;
    source = options.source();
    held = false;
    since = win.performance.now();
    video.preload = 'auto';
    video.src = source;
    if (at) video.addEventListener('loadedmetadata', () => { video.currentTime = at; }, { once: true });
  }

  /* Whether the clip can run from here to its end without a stop, at the pace it has arrived so far. The browser's own
     word for that, canplaythrough, comes too early: it takes every second of a clip to weigh the same, and these weigh
     most where a screen changes.
     A step picked while the clip loads moves it ahead, and from there it arrives as a second piece. The pace is that of
     all pieces; what is still to come is counted from the end of the piece the clip stands in. */
  function enough(): boolean {
    const { buffered, currentTime, duration, playbackRate } = video;
    let arrived = 0;
    let reach = currentTime;
    for (let i = 0; i < buffered.length; i += 1) {
      const [from, to] = [buffered.start(i), buffered.end(i)];
      arrived += to - from;
      if (from <= currentTime && currentTime < to) reach = to;
    }
    const rest = ((duration - reach) * (win.performance.now() - since)) / arrived;
    return rest <= (SHARE * (duration - currentTime) * 1000) / playbackRate;
  }

  /* A clip that starts on its first few frames stops again and again on a slow connection. It is held only now,
     after play(), because an iPhone loads hardly anything before that. */
  function running(): void {
    if (!alive || held) return;
    if (started || enough()) {
      started = true;
      light();
    } else {
      held = true;
      video.pause();
    }
  }

  function arriving(): void {
    if (held && enough()) release();
  }

  /* Also when the browser has stopped loading (Chrome does, 15 seconds into a pause): then waiting brings no more. */
  function release(): void {
    if (!held) return;
    held = false;
    started = true;
    sync();
  }

  function refuse(error: unknown): void {
    // A pause, or a new source, cut the start short: not a refusal.
    if (alive && (error as DOMException)?.name !== 'AbortError') giveUp();
  }

  function giveUp(): void {
    // A clip that did not arrive is fetched again when someone asks for it.
    if (video.error) source = '';
    held = false;
    refused = true;
    setWanted(false);
    sync();
  }

  /* Someone pressed play or pause. A clip then starts at once, with what there is of it. */
  function press(next: boolean): void {
    refused = held = false;
    started = true;
    setWanted(next);
    sync();
  }

  function onGesture(event: Event): void {
    if (!refused || !options.inView()) return;
    if (face.querySelector('.pause')?.contains(event.target as Node)) return;
    press(true);
  }

  function drawn(_now: number, meta: { mediaTime: number }): void {
    options.onFrame?.(meta.mediaTime);
    frame = frames.requestVideoFrameCallback!(drawn);
  }

  function ticking(): void {
    options.onFrame?.(video.currentTime);
    frame = video.paused ? 0 : win.requestAnimationFrame(ticking);
  }

  const perFrame = typeof frames.requestVideoFrameCallback === 'function';
  if (options.onFrame) {
    if (perFrame) frame = frames.requestVideoFrameCallback!(drawn);
    else video.addEventListener('play', ticking);
  }
  video.addEventListener('progress', arriving);
  video.addEventListener('suspend', release);
  video.addEventListener('error', giveUp);
  const gestures = ['touchend', 'click', 'keydown'] as const;
  gestures.forEach((type) => win.addEventListener(type, onGesture, { passive: true }));

  return {
    video,
    still,
    get wanted() {
      return wanted;
    },
    get started() {
      return started;
    },
    sync,
    toggle: () => press(!wanted),
    destroy(): void {
      alive = false;
      win.clearTimeout(patience);
      video.pause();
      video.removeEventListener('play', ticking);
      video.removeEventListener('progress', arriving);
      video.removeEventListener('suspend', release);
      video.removeEventListener('error', giveUp);
      gestures.forEach((type) => win.removeEventListener(type, onGesture));
      if (perFrame) frames.cancelVideoFrameCallback?.(frame);
      else win.cancelAnimationFrame(frame);
    },
  };
}
