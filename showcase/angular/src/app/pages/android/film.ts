/* A clip on one of the page's phones. The picture under the video is what shows until
   the clip runs, and it follows the theme by itself, so the video carries no poster.

   A browser may refuse to start a clip by itself (an iPhone in Low Power Mode does).
   Then the clip counts as paused, and the next tap anywhere on the page starts it. */

import ANDROID_CLIPS from '../../core/android/android-clips.json';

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
  playing: boolean;
}

export interface Film {
  readonly video: HTMLVideoElement;
  readonly wanted: boolean;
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
  const frames = video as FrameVideo;
  let wanted = options.playing;
  let refused = false;
  let source = '';
  let frame = 0;
  let alive = true;

  function setWanted(next: boolean): void {
    wanted = next;
    options.onPausedChange(!next);
  }

  function sync(): void {
    if (!alive) return;
    const next = options.source();
    if (!wanted || !options.inView()) {
      video.pause();
      return;
    }
    const waits = !!options.waits?.();
    if (waits) video.preload = 'auto';
    if (next !== source) {
      // The same moment of the other theme's clip, when the theme changes under it.
      const at = source ? video.currentTime : 0;
      source = next;
      video.src = next;
      if (at) video.addEventListener('loadedmetadata', () => { video.currentTime = at; }, { once: true });
    }
    if (waits) return;
    video.play()?.catch((error: unknown) => {
      // A pause, or a new source, cut the start short: not a refusal.
      if (!alive || (error as DOMException)?.name === 'AbortError') return;
      refused = true;
      setWanted(false);
    });
  }

  function toggle(): void {
    refused = false;
    setWanted(!wanted);
    sync();
  }

  function onGesture(event: Event): void {
    if (!refused || !options.inView()) return;
    const face = video.parentElement;
    if (face?.querySelector('.pause')?.contains(event.target as Node)) return;
    refused = false;
    setWanted(true);
    sync();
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
  const gestures = ['touchend', 'click', 'keydown'] as const;
  gestures.forEach((type) => win.addEventListener(type, onGesture, { passive: true }));

  return {
    video,
    get wanted() {
      return wanted;
    },
    sync,
    toggle,
    destroy(): void {
      alive = false;
      video.pause();
      video.removeEventListener('play', ticking);
      gestures.forEach((type) => win.removeEventListener(type, onGesture));
      if (perFrame) frames.cancelVideoFrameCallback?.(frame);
      else win.cancelAnimationFrame(frame);
    },
  };
}
