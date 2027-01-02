import { Component, DOCUMENT, ElementRef, LOCALE_ID, NgZone, OnDestroy, OnInit, Renderer2, WritableSignal, afterNextRender, inject, signal, viewChild, viewChildren } from '@angular/core';
import { Meta, Title } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';

import { PixelLoaderComponent } from '../../components/pixel-loader/pixel-loader.component';
import ANDROID_RELEASE from '../../core/android/android-release.json';
import { HOST, buildLocaleUrl, emitLocaleHead } from '../../core/seo/locale-seo';
import { PageJsonLdService } from '../../core/seo/page-json-ld.service';
import { pageSchema } from '../../core/seo/page-schema';
import { DepthEndComponent } from '../../layout/depth/depth-end.component';
import { DepthRailComponent, type DepthRailItem } from '../../layout/depth/depth-rail.component';
import { DepthStageDirective } from '../../layout/depth/depth-stage.directive';
import { DepthSway, createDepthSway } from '../../layout/depth/depth-sway';
import { Film, clipsFor, createFilm } from './film';
import { LiveScreen, createLiveScreen } from './live-screen';
import { Frame, QR_CODES, QR_SIZE, REST_MS, SHIFT_MS, Shift, codePath, planShift, shiftFrame } from './qr-letters';

const ROUTE_PATH = '/android';
const OG_IMAGE = `${HOST}/assets/fsb_logo_dark.png`;
const OG_IMAGE_ALT = $localize`:@@android.og.imageAlt:FSB Full Self-Browsing logo`;
const SITE_NAME = $localize`:@@site.name:FSB - Full Self-Browsing`;

type FilmName = 'home' | 'onboarding';

/* The plane each clip is on. */
const FILM_PLANE: Readonly<Record<FilmName, number>> = { home: 0, onboarding: 1 };
const SETUP_PLANE = FILM_PLANE.onboarding;
const DOWNLOAD_PLANE = FILM_PLANE.home;

/* Where each step sits in the onboarding clip, in seconds. A step with `hold` stays
   on its last frame that long, in milliseconds: its words take longer than its film. */
const STEP_FILM: readonly { readonly from: number; readonly to: number; readonly hold?: number }[] = [
  { from: 0, to: 0.85, hold: 3800 },
  { from: 0.85, to: 7.65 },
  { from: 7.65, to: 9.05, hold: 5900 },
  { from: 9.05, to: Infinity },
];
const ONBOARDING_SECONDS = 17.4;
const ONBOARDING_RATE = 1.1;

/* Below this width the steps show one at a time, over the clip (see the styles). */
const ONE_STEP = '(max-width: 639px)';
const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';
/* From this width the page shows the QR code (see the styles). */
const CODE_SHOWN = '(min-width: 960px)';
const SWIPE_PX = 40;
/* How long the pointer rests before a phone turns back to face the reader. */
const POINTER_REST_MS = 2500;
const COPIED_MS = 1600;
/* How long the page shows without its first phone before that sets off (see the styles). */
const ENTRANCE_MS = 250;

@Component({
  selector: 'app-android-page',
  standalone: true,
  imports: [RouterLink, PixelLoaderComponent, DepthStageDirective, DepthRailComponent, DepthEndComponent],
  templateUrl: './android-page.component.html',
  styleUrl: './android-page.component.scss',
})
export class AndroidPageComponent implements OnInit, OnDestroy {
  private readonly title = inject(Title);
  private readonly meta = inject(Meta);
  private readonly renderer = inject(Renderer2);
  private readonly doc = inject(DOCUMENT);
  private readonly localeId = inject(LOCALE_ID);
  private readonly pageJsonLd = inject(PageJsonLdService);
  private readonly zone = inject(NgZone);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  private readonly homeVideo = viewChild.required<ElementRef<HTMLVideoElement>>('home');
  private readonly onboardingVideo = viewChild.required<ElementRef<HTMLVideoElement>>('onboarding');
  private readonly scenes = viewChildren<ElementRef<HTMLElement>>('scene');
  private readonly twirl = viewChild.required<ElementRef<HTMLElement>>('twirl');
  private readonly tabs = viewChild.required<ElementRef<HTMLElement>>('tabs');
  private readonly steps = viewChild.required<ElementRef<HTMLElement>>('steps');
  private readonly command = viewChild.required<ElementRef<HTMLElement>>('commandText');
  private readonly why = viewChild.required<ElementRef<HTMLDialogElement>>('why');
  private readonly scan = viewChild.required<ElementRef<HTMLElement>>('scan');
  private readonly qrStay = viewChild.required<ElementRef<SVGPathElement>>('qrStay');
  private readonly qrRest = viewChild.required<ElementRef<SVGPathElement>>('qrRest');
  private readonly qrFly = viewChild.required<ElementRef<SVGPathElement>>('qrFly');

  readonly release = ANDROID_RELEASE;
  /** The install command, in the parts that must not break across lines. */
  readonly commandParts = ['npx -y', 'fsb-mcp-server@latest', 'install --all'] as const;
  readonly qrBox = `0 0 ${QR_SIZE} ${QR_SIZE}`;
  readonly qrPath = codePath(QR_CODES[0]);
  readonly clips = clipsFor(this.localeId);

  /** There is something on the screen of the phone: its clip, or the picture that stands in for it. */
  readonly homeLit = signal(false);
  readonly onboardingLit = signal(false);
  /** The first phone is in its place. Once there it stays, also in a window that becomes as narrow as a phone later. */
  readonly landed = signal(false);
  readonly homePaused = signal(false);
  readonly onboardingPaused = signal(false);
  readonly step = signal(0);
  readonly blockedOpen = signal(false);
  readonly copyLabel = signal(COPY_LABELS.copy);

  private films?: Record<FilmName, Film>;
  private live?: LiveScreen;
  private sways: DepthSway[] = [];
  private detach: (() => void)[] = [];
  private plane = 0;
  private entranceTimer = 0;
  private copyTimer = 0;

  /* The steps move on by themselves, in time with the clip, until the reader takes over. */
  private guiding = true;
  private guideFrame = 0;
  private stepSpent = 0;
  private lastTick = 0;
  private lastFilmTime = 0;
  private touchFrom: { x: number; y: number } | null = null;

  /* The squares of the QR code shift from F to S to B, over and over. Never under reduced motion. */
  private codeMoves = false;
  private codeAt = 0;
  private codeFrame = 0;
  private codeTimer = 0;
  /* Each shift is planned once and then kept. */
  private readonly shifts: Shift[] = [];

  constructor() {
    afterNextRender(() => this.zone.runOutsideAngular(() => this.start()));
  }

  ngOnInit(): void {
    const url = buildLocaleUrl(this.localeId, ROUTE_PATH);
    const t = $localize`:@@android.meta.title:Download FSB for Android | Your agent on your phone`;
    const d = $localize`:@@android.meta.description:FSB for Android lets the AI agent you already use tap, type and scroll in your own apps. Download the app, pair it over Wi-⁠Fi, and touch the screen to pause it.`;
    this.applyMeta(t, d, url);
    this.pageJsonLd.set('android-page', {
      '@context': 'https://schema.org',
      '@graph': [
        { ...pageSchema(this.localeId, ROUTE_PATH, t, d), mainEntity: { '@id': `${HOST}/#android` } },
        {
          '@type': 'MobileApplication',
          '@id': `${HOST}/#android`,
          name: 'FSB for Android',
          description: d,
          url,
          operatingSystem: `Android ${ANDROID_RELEASE.minAndroid}+`,
          applicationCategory: 'UtilitiesApplication',
          softwareVersion: ANDROID_RELEASE.version,
          fileSize: `${ANDROID_RELEASE.megabytes}MB`,
          downloadUrl: ANDROID_RELEASE.url,
          releaseNotes: ANDROID_RELEASE.notesUrl,
          publisher: { '@id': `${HOST}/#org` },
          offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
        },
      ],
    });
  }

  ngOnDestroy(): void {
    this.pageJsonLd.remove('android-page');
    this.detach.forEach((off) => off());
    this.sways.forEach((sway) => sway.destroy());
    this.live?.destroy();
    if (this.films) Object.values(this.films).forEach((film) => film.destroy());
    // The server's window, where pages are drawn ahead of time, has none of these.
    const win = this.doc.defaultView;
    win?.cancelAnimationFrame?.(this.guideFrame);
    win?.cancelAnimationFrame?.(this.codeFrame);
    win?.clearTimeout?.(this.codeTimer);
    win?.clearTimeout?.(this.entranceTimer);
    win?.clearTimeout?.(this.copyTimer);
  }

  onPlane(index: number): void {
    this.plane = index;
    this.syncFilms();
    this.zone.runOutsideAngular(() => this.syncCode());
    if (index === DOWNLOAD_PLANE) this.live?.setSeconds();
    if (index === SETUP_PLANE) this.zone.runOutsideAngular(() => this.guide());
  }

  toggleFilm(name: FilmName): void {
    this.films?.[name].toggle();
  }

  toggleBlocked(): void {
    this.guiding = false;
    this.blockedOpen.update((open) => !open);
  }

  async copyCommand(): Promise<void> {
    this.guiding = false;
    const text = this.command().nativeElement;
    try {
      await this.doc.defaultView!.navigator.clipboard.writeText(this.commandParts.join(' '));
      this.copyLabel.set(COPY_LABELS.copied);
    } catch {
      // No clipboard access: the command is selected instead, ready to copy.
      this.doc.defaultView?.getSelection()?.selectAllChildren(text);
      this.copyLabel.set(COPY_LABELS.selected);
    }
    clearTimeout(this.copyTimer);
    this.copyTimer = this.zone.runOutsideAngular(() => window.setTimeout(() => this.copyLabel.set(COPY_LABELS.copy), COPIED_MS));
  }

  /** The reader chose a step: it stays, and the clip goes to it. */
  pickStep(index: number): void {
    if (index < 0 || index >= STEP_FILM.length) return;
    this.guiding = false;
    if (index === this.step()) return;
    this.showStep(index, index > this.step() ? 1 : -1);
    const film = this.films?.onboarding;
    if (!film) return;
    film.video.currentTime = STEP_FILM[index].from;
    this.lastFilmTime = 0;
    film.sync();
  }

  onTouchStart(event: TouchEvent): void {
    const touch = event.touches.length === 1 ? event.touches[0] : null;
    this.touchFrom = touch && { x: touch.clientX, y: touch.clientY };
  }

  /* A sideways swipe changes the step. Up and down belong to the planes. */
  onTouchEnd(event: TouchEvent): void {
    const from = this.touchFrom;
    this.touchFrom = null;
    if (!from || !this.matches(ONE_STEP)) return;
    const dx = event.changedTouches[0].clientX - from.x;
    const dy = event.changedTouches[0].clientY - from.y;
    const forward = this.rtl() ? dx > 0 : dx < 0;
    if (Math.abs(dx) > SWIPE_PX && Math.abs(dx) > Math.abs(dy) * 1.5) this.pickStep(this.step() + (forward ? 1 : -1));
  }

  openWhy(): void {
    this.why().nativeElement.showModal();
  }

  closeWhy(): void {
    this.why().nativeElement.close();
  }

  onWhyClick(event: MouseEvent): void {
    if (event.target === this.why().nativeElement) this.closeWhy();
  }

  private matches(query: string): boolean {
    return !!this.doc.defaultView?.matchMedia?.(query).matches;
  }

  private rtl(): boolean {
    return this.doc.documentElement.dir === 'rtl';
  }

  private start(): void {
    const win = this.doc.defaultView!;
    const still = this.matches(REDUCED_MOTION);
    this.live = createLiveScreen(this.host.nativeElement, this.clips.language);
    const film = (name: FilmName, video: HTMLVideoElement, paused: WritableSignal<boolean>, lit: WritableSignal<boolean>): Film => {
      paused.set(still);
      return createFilm(video, {
        playing: !still,
        source: () => `${this.clips.folder}${name}-${this.doc.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark'}.mp4`,
        inView: () => this.plane === FILM_PLANE[name] && !this.doc.hidden,
        waits: name === 'home' ? () => !this.landed() : undefined,
        onFrame: name === 'home' ? (seconds) => this.live?.onFrame(seconds) : undefined,
        onPausedChange: (value) => paused.set(value),
        onLit: () => lit.set(true),
      });
    };
    this.films = {
      home: film('home', this.homeVideo().nativeElement, this.homePaused, this.homeLit),
      onboarding: film('onboarding', this.onboardingVideo().nativeElement, this.onboardingPaused, this.onboardingLit),
    };
    this.films.onboarding.video.defaultPlaybackRate = ONBOARDING_RATE;
    this.films.onboarding.video.playbackRate = ONBOARDING_RATE;
    this.guiding = !still;
    this.codeMoves = !still;

    const sync = (): void => this.syncFilms();
    this.listen(this.doc, 'visibilitychange', sync);
    const theme = new win.MutationObserver(sync);
    theme.observe(this.doc.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    this.detach.push(() => theme.disconnect());
    const oneStep = win.matchMedia(ONE_STEP);
    const onWidth = (): void => {
      sync();
      if (this.plane === SETUP_PLANE) this.guide();
    };
    oneStep.addEventListener('change', onWidth);
    this.detach.push(() => oneStep.removeEventListener('change', onWidth));
    const codeShown = win.matchMedia(CODE_SHOWN);
    const code = (): void => this.syncCode();
    this.listen(this.doc, 'visibilitychange', code);
    codeShown.addEventListener('change', code);
    this.detach.push(() => codeShown.removeEventListener('change', code));

    // The planes listen on the window for these; the dialog keeps its own.
    const dialog = this.why().nativeElement;
    for (const type of ['wheel', 'touchstart', 'touchmove', 'touchend', 'keydown']) {
      this.listen(dialog, type, (event) => event.stopPropagation());
    }
    if (!still) this.followPointer(win);
    this.bringIn(win);
    this.syncFilms();
    this.syncCode();
    if (this.plane === SETUP_PLANE) this.guide();
  }

  private listen(target: EventTarget, type: string, handler: (event: Event) => void): void {
    target.addEventListener(type, handler, { passive: true });
    this.detach.push(() => target.removeEventListener(type, handler));
  }

  /* The styles bring the first phone in on a phone's screen, and wait twelve seconds for this: it sets off, with
     its picture on, as soon as that has loaded and someone can see it. Its clip starts when it has landed. Anywhere
     else, and for people who asked for less motion, nothing moves here and the phone is in its place at once. */
  private bringIn(win: Window): void {
    const moves = this.twirl().nativeElement.getAnimations?.() ?? [];
    if (!moves.length) {
      this.landed.set(true);
      return;
    }
    const land = (): void => {
      this.landed.set(true);
      this.films?.home.sync();
    };
    // A window made wider meanwhile ends the entrance early, which counts as landed too.
    Promise.all(moves.map((move) => move.finished)).then(land, land);
    let pictured = false;
    const launch = (): void => {
      if (this.landed()) return;
      const { hidden } = this.doc;
      // Time passes in a hidden tab too: the entrance would be over before anyone comes to look. Only what was
      // held is played, because the styles can no longer end a movement that a script has played (Chrome).
      for (const move of moves) {
        if (hidden && move.playState === 'running') move.pause();
        if (!hidden && move.playState === 'paused') move.play();
      }
      if (hidden || !pictured) return;
      // The letters go while the phone still waits to set off.
      this.homeLit.set(true);
      win.clearTimeout(this.entranceTimer);
      this.entranceTimer = win.setTimeout(() => {
        if (this.landed()) return;
        for (const move of moves) move.currentTime = Math.max(Number(move.currentTime), Number(move.effect?.getTiming().delay));
      }, ENTRANCE_MS);
    };
    // Not for the whole page: its load event waits for the first frame of a clip. A picture that fails holds nothing up.
    const picture = (): void => {
      pictured = true;
      launch();
    };
    this.films!.home.still.decode().then(picture, picture);
    this.listen(this.doc, 'visibilitychange', launch);
    launch();
  }

  private syncFilms(): void {
    if (this.films) Object.values(this.films).forEach((film) => film.sync());
  }

  /* The phone in view leans toward the pointer (--px and --py, each from -1 to 1).
     Without a pointer the same two numbers come from how the reader's phone is held. */
  private followPointer(win: Window): void {
    const scenes = this.scenes().map((scene) => scene.nativeElement);
    const lean = (scene: HTMLElement, x: number, y: number): void => {
      scene.style.setProperty('--px', x.toFixed(3));
      scene.style.setProperty('--py', y.toFixed(3));
    };
    let resting = 0;
    const rest = (): void => {
      win.clearTimeout(resting);
      scenes.forEach((scene) => {
        scene.classList.add('is-back');
        lean(scene, 0, 0);
      });
    };
    this.listen(win, 'pointermove', (event) => {
      const { pointerType, clientX, clientY } = event as PointerEvent;
      const scene = scenes[this.plane];
      if (pointerType === 'touch' || !scene) return;
      scene.classList.remove('is-back');
      lean(scene, (clientX / win.innerWidth) * 2 - 1, (clientY / win.innerHeight) * 2 - 1);
      win.clearTimeout(resting);
      resting = win.setTimeout(rest, POINTER_REST_MS);
    });
    this.listen(this.doc.documentElement, 'pointerleave', rest);
    this.detach.push(() => win.clearTimeout(resting));
    this.sways = scenes.map((scene) => createDepthSway(scene));
  }

  /* The next step comes from where the language reads on to, and the one before it from the other side. */
  private showStep(index: number, from: 1 | -1): void {
    this.steps().nativeElement.style.setProperty('--from', String(this.rtl() ? -from : from));
    this.step.set(index);
    this.stepSpent = 0;
  }

  /* Runs while one step shows at a time: fills the line under its number, holds the
     clip on a step's last frame, and moves on while the reader has not taken over. */
  private guide(): void {
    const win = this.doc.defaultView!;
    this.stepSpent = 0;
    this.lastTick = win.performance.now();
    win.cancelAnimationFrame(this.guideFrame);
    this.guideFrame = win.requestAnimationFrame((now) => this.guideTick(now));
  }

  private guideTick(now: number): void {
    const film = this.films?.onboarding;
    if (!film || this.plane !== SETUP_PLANE || !this.matches(ONE_STEP)) return;
    this.guideFrame = this.doc.defaultView!.requestAnimationFrame((next) => this.guideTick(next));
    const passed = Math.min(100, now - this.lastTick);
    this.lastTick = now;
    if (!film.wanted || this.doc.hidden) return;

    const { from, to, hold } = STEP_FILM[this.step()];
    const at = film.video.currentTime;
    const end = Math.min(to, film.video.duration || ONBOARDING_SECONDS);
    // The last step ends where the clip loops back to its start.
    const over = to === Infinity ? at < this.lastFilmTime - 1 : at >= to;
    this.lastFilmTime = at;
    // The first words wait for the clip they belong to.
    if (film.started) this.stepSpent += passed;
    let done = hold ? this.stepSpent / hold : (at - from) / (end - from);
    if (hold && over && !film.video.paused) film.video.pause();
    if (hold ? this.stepSpent >= hold : over) {
      if (this.guiding) {
        this.showStep((this.step() + 1) % STEP_FILM.length, 1);
        done = 0;
        film.sync();
      } else if (!hold) {
        film.video.currentTime = from;
        this.lastFilmTime = 0;
      }
    }
    this.tabs().nativeElement.style.setProperty('--done', this.guiding ? Math.min(1, Math.max(0, done)).toFixed(3) : '1');
  }

  /* The code moves only where it can be seen: on the download plane, in a tab in view, on
     a screen wide enough to show it. Anywhere else it rests on the letter it was on. */
  private syncCode(): void {
    const win = this.doc.defaultView;
    if (!win || !this.codeMoves) return;
    win.cancelAnimationFrame(this.codeFrame);
    win.clearTimeout(this.codeTimer);
    this.drawCode(codePath(QR_CODES[this.codeAt]));
    this.scan().nativeElement.setAttribute('data-moves', '');
    if (this.plane !== DOWNLOAD_PLANE || this.doc.hidden || !this.matches(CODE_SHOWN)) return;
    this.codeTimer = win.setTimeout(() => this.shiftCode(win), REST_MS);
  }

  private shiftCode(win: Window): void {
    const next = (this.codeAt + 1) % QR_CODES.length;
    const { stay, moves } = (this.shifts[this.codeAt] ??= planShift(QR_CODES[this.codeAt], QR_CODES[next]));
    const from = win.performance.now();
    const tick = (now: number): void => {
      const progress = (now - from) / SHIFT_MS;
      if (progress >= 1) {
        this.codeAt = next;
        this.syncCode();
        return;
      }
      this.drawMoves(shiftFrame(moves, progress));
      this.codeFrame = win.requestAnimationFrame(tick);
    };
    this.drawCode(stay);
    tick(from);
  }

  private drawCode(stay: string): void {
    this.qrStay().nativeElement.setAttribute('d', stay);
    this.drawMoves({ resting: '', flying: '' });
  }

  private drawMoves({ resting, flying }: Frame): void {
    this.qrRest().nativeElement.setAttribute('d', resting);
    this.qrFly().nativeElement.setAttribute('d', flying);
  }

  private applyMeta(t: string, d: string, url: string): void {
    this.title.setTitle(t);
    this.meta.updateTag({ name: 'description', content: d });
    this.meta.updateTag({ property: 'og:title', content: t });
    this.meta.updateTag({ property: 'og:description', content: d });
    this.meta.updateTag({ property: 'og:url', content: url });
    this.meta.updateTag({ property: 'og:type', content: 'website' });
    this.meta.updateTag({ property: 'og:image', content: OG_IMAGE });
    this.meta.updateTag({ property: 'og:image:width', content: '1000' });
    this.meta.updateTag({ property: 'og:image:height', content: '1000' });
    this.meta.updateTag({ property: 'og:image:alt', content: OG_IMAGE_ALT });
    this.meta.updateTag({ property: 'og:site_name', content: SITE_NAME });
    this.meta.updateTag({ name: 'twitter:card', content: 'summary' });
    this.meta.updateTag({ name: 'twitter:title', content: t });
    this.meta.updateTag({ name: 'twitter:description', content: d });
    this.meta.updateTag({ name: 'twitter:image', content: OG_IMAGE });
    this.meta.updateTag({ name: 'twitter:image:alt', content: OG_IMAGE_ALT });
    emitLocaleHead(this.renderer, this.doc, this.localeId, ROUTE_PATH);
  }

  readonly playLabel = $localize`:@@android.film.play:Play the clip`;
  readonly pauseLabel = $localize`:@@android.film.pause:Pause the clip`;
  readonly stepLabels: readonly string[] = [
    $localize`:@@android.setup.step1.aria:Step 1, Install it`,
    $localize`:@@android.setup.step2.aria:Step 2, Turn it on`,
    $localize`:@@android.setup.step3.aria:Step 3, Add FSB to your agent`,
    $localize`:@@android.setup.step4.aria:Step 4, Pair them`,
  ];
  readonly rail: readonly DepthRailItem[] = [
    $localize`:@@android.depth.rail.download:Download`,
    $localize`:@@android.setup.title:Set it up`,
    $localize`:@@depth.rail.index:Index`,
  ].map((label, layer) => ({ label, layer }));
  readonly railLabel = $localize`:@@android.depth.rail.aria:FSB for Android sections`;
}

const COPY_LABELS = {
  copy: $localize`:@@android.setup.copy:Copy`,
  copied: $localize`:@@android.setup.copied:Copied`,
  selected: $localize`:@@android.setup.selected:Selected`,
};
