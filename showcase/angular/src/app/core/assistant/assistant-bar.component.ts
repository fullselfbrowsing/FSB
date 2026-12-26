import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  ViewEncapsulation,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';

import { DepthStateService } from '../../layout/depth/depth-state.service';
import { askAssistant, assistantAvailable } from './assistant-client';
import { AssistantEvent, LIMITS, LINKS, PAGE_NAMES, Turn, pageOfPath } from './assistant-contract';
import { openQuestion, pageReady, questionText, sectionShown, showSection } from './assistant-pointer';
import { TEXT, problemText } from './assistant-text';
import { OfferedLink, Tour, createTour, linkUrl } from './assistant-tour';

type Mode = 'compose' | 'run' | 'steer' | 'done';

type Offer = OfferedLink & { readonly state: 'waiting' | 'opened' | 'blocked' | 'closed' };

interface Run {
  readonly turn: string;
  readonly question: string;
  readonly stop: AbortController;
}

const SUMMONED_MS = 5000;
const DONE_MS = 1600;
const KEPT_TURNS = 12;

/* The website assistant's bar: a text box at the bottom edge that becomes a status pill
   while the assistant works, with its answer in a card above. It is the autopilot's bar
   from the extension, drawn on the site (design-system/surfaces/showcase.md). On Support
   it is always there; elsewhere hovering or focusing the brand in the nav brings it for a
   few seconds. The shell loads it, on the English site only. */
@Component({
  selector: 'app-assistant-bar',
  standalone: true,
  templateUrl: './assistant-bar.component.html',
  styleUrl: './assistant-bar.component.scss',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[attr.id]': "available() ? 'fsb-support-concierge' : null",
    '[class.over-cue]': 'overCue()',
    '(pointerenter)': 'inside.set(true)',
    '(pointerleave)': 'inside.set(false); stay()',
    '(focusin)': 'focusInside.set(true)',
    '(focusout)': 'focusInside.set(false); stay()',
    '(document:pointerdown)': 'onPointerDown($event)',
    '(document:keydown.escape)': 'dismiss()',
  },
})
export class AssistantBarComponent {
  /** Counts how often the brand in the nav was hovered or focused. */
  readonly summons = input(0);
  /** The page list sits at the bottom edge, so the bar goes above it. */
  readonly overCue = input(false);

  readonly text = TEXT;
  readonly maxLength = LIMITS.QUESTION_CHARS;

  readonly available = signal(false);
  readonly mode = signal<Mode>('compose');
  readonly draft = signal('');
  readonly line = signal('');
  /* Flips with each new line, so the line's entrance plays again. */
  readonly lineTurn = signal(false);
  readonly acting = signal(false);
  readonly stopped = signal(false);
  readonly seconds = signal(0);
  readonly answer = signal('');
  readonly offer = signal<Offer | null>(null);
  readonly turns = signal<readonly Turn[]>([]);
  readonly historyOpen = signal(false);
  readonly cardOpen = signal(false);
  readonly announced = signal('');
  readonly inside = signal(false);
  readonly focusInside = signal(false);
  private readonly summoned = signal(false);

  private readonly router = inject(Router);
  private readonly depth = inject(DepthStateService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly path = signal(this.router.url);
  private readonly askField = viewChild<ElementRef<HTMLInputElement>>('ask');
  private readonly steerField = viewChild<ElementRef<HTMLInputElement>>('steer');

  readonly running = computed(() => this.mode() === 'run' || this.mode() === 'steer');
  readonly onSupport = computed(() => pageOfPath(this.path()) === 'support');
  /* The last plane of Support is the site index: a list of links the bar would cover. */
  private readonly atIndex = computed(() => {
    const active = this.depth.active();
    return active !== null && active > 0 && active === document.querySelectorAll('.fsb-depth-layer').length - 1;
  });
  readonly shown = computed(
    () =>
      this.available() &&
      (this.running() || this.cardOpen() || this.historyOpen() || this.summoned() || this.inside() || this.focusInside() || (this.onSupport() && !this.atIndex())),
  );
  readonly tone = computed(() => {
    if (this.mode() === 'done') return this.stopped() ? 'idle' : 'done';
    if (this.running()) return this.acting() ? 'acting' : 'thinking';
    return 'ask';
  });
  readonly clock = computed(() => `${Math.floor(this.seconds() / 60)}:${String(this.seconds() % 60).padStart(2, '0')}`);
  readonly earlier = computed(() => [...this.turns()].reverse());
  readonly offerText = computed(() => {
    const offer = this.offer();
    if (!offer) return null;
    return {
      question: TEXT.openLink(LINKS[offer.target].name),
      address: LINKS[offer.target].url,
      url: linkUrl(offer),
      draft: offer.issueTitle ? TEXT.draft(offer.issueTitle) : '',
      result: offer.state === 'opened' ? TEXT.opened : offer.state === 'closed' ? TEXT.leftClosed : offer.state === 'blocked' ? TEXT.blocked : '',
    };
  });

  private tour?: Tour;
  private run?: Run;
  private acts: Promise<unknown> = Promise.resolve();
  private clockTimer?: ReturnType<typeof setInterval>;
  private doneTimer?: ReturnType<typeof setTimeout>;
  private summonTimer?: ReturnType<typeof setTimeout>;

  constructor() {
    this.router.events
      .pipe(filter((event): event is NavigationEnd => event instanceof NavigationEnd), takeUntilDestroyed())
      .subscribe((event) => this.path.set(event.urlAfterRedirects));
    effect(() => {
      if (this.summons() > 0) this.stay();
    });
    afterNextRender(async () => this.available.set(await assistantAvailable()));
    inject(DestroyRef).onDestroy(() => {
      this.run?.stop.abort();
      clearInterval(this.clockTimer);
      clearTimeout(this.doneTimer);
      clearTimeout(this.summonTimer);
    });
  }

  /** Keeps the bar a few seconds more on pages where it is a guest. */
  stay(): void {
    this.summoned.set(true);
    clearTimeout(this.summonTimer);
    this.summonTimer = setTimeout(() => this.summoned.set(false), SUMMONED_MS);
  }

  submit(): void {
    const question = this.draft().trim();
    if (!question) return this.askField()?.nativeElement.focus();
    void this.ask(question);
  }

  /** Opens the box under the status line, or sends what is in it. */
  steer(): void {
    if (this.mode() === 'run') {
      this.mode.set('steer');
      this.steerField()?.nativeElement.focus();
      return;
    }
    const extra = this.draft().trim();
    if (!extra || !this.run) return this.leaveSteer();
    // The question as it now stands is asked again; the unfinished answer is dropped.
    void this.ask(`${this.run.question}\n${extra}`.slice(-LIMITS.QUESTION_CHARS));
  }

  leaveSteer(): void {
    this.draft.set('');
    if (this.mode() === 'steer') this.mode.set('run');
  }

  stop(): void {
    const run = this.run;
    if (!run) return;
    run.stop.abort();
    this.tour?.delivered(run.turn, 'interrupted');
    this.offer.set(null);
    this.finish(run, true);
  }

  about(event: MouseEvent): void {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    void this.router.navigateByUrl('/concierge');
  }

  toggleHistory(): void {
    this.historyOpen.update((open) => !open);
    this.cardOpen.set(false);
  }

  showTurn(turn: Turn): void {
    this.answer.set(turn.a);
    this.offer.set(null);
    this.historyOpen.set(false);
    this.cardOpen.set(true);
    this.askField()?.nativeElement.focus();
  }

  /** Escape, or a press anywhere else: the cards go, a running answer does not. */
  dismiss(): void {
    if (this.mode() === 'steer') return this.leaveSteer();
    this.historyOpen.set(false);
    if (!this.running()) this.cardOpen.set(false);
  }

  onPointerDown(event: Event): void {
    if (!event.composedPath().includes(this.host.nativeElement)) this.dismiss();
  }

  onKey(event: KeyboardEvent, send: () => void): void {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    send();
  }

  async openOffer(): Promise<void> {
    const offer = this.offer();
    if (offer?.state !== 'waiting') return;
    const result = await this.tour?.open();
    this.offer.set({ ...offer, state: result === 'opened' ? 'opened' : result === 'blocked' ? 'blocked' : 'closed' });
  }

  declineOffer(): void {
    const offer = this.offer();
    if (offer) this.offer.set({ ...offer, state: 'closed' });
  }

  private async ask(question: string): Promise<void> {
    this.run?.stop.abort();
    if (this.run) this.tour?.delivered(this.run.turn, 'interrupted');
    clearTimeout(this.doneTimer);
    const run: Run = { turn: crypto.randomUUID(), question, stop: new AbortController() };
    this.run = run;
    this.acts = Promise.resolve();
    this.tour ??= this.createTour();
    this.draft.set('');
    this.answer.set('');
    this.offer.set(null);
    this.stopped.set(false);
    this.historyOpen.set(false);
    this.cardOpen.set(false);
    this.seconds.set(0);
    clearInterval(this.clockTimer);
    this.clockTimer = setInterval(() => this.seconds.update((n) => n + 1), 1000);
    this.mode.set('run');
    this.say(TEXT.thinking);

    let problem: string | null = null;
    const place = { page: pageOfPath(this.router.url), section: sectionShown(this.depth.active()) };
    await askAssistant({ question, history: this.turns(), ...place }, run.stop.signal, (event) => {
      if (event.event === 'error') problem = event.reason;
      else this.take(event, run);
    });
    // What the assistant shows may still be on its way when its last word is in.
    await this.acts;
    if (run !== this.run || run.stop.signal.aborted) return;
    if (problem !== null && !this.answer() && !this.offer()) this.answer.set(problemText(problem));
    else this.turns.update((turns) => [...turns, { q: question, a: this.answer() || TEXT.here }].slice(-KEPT_TURNS));
    if (!this.answer()) this.answer.set(TEXT.here);
    this.cardOpen.set(true);
    this.announced.set(this.answer());
    this.tour.delivered(run.turn, 'completed');
    this.finish(run, false);
  }

  private take(event: AssistantEvent, run: Run): void {
    if (event.event === 'step') {
      const line = event.step === 'searching' ? TEXT.searching : event.step === 'reading' ? TEXT.reading(event.title ?? '') : TEXT.thinking;
      this.say(line, event.step !== 'answering');
    } else if (event.event === 'text') {
      this.answer.set(event.text);
      this.cardOpen.set(event.text !== '' || this.offer() !== null);
    } else if (event.event === 'act') {
      this.acts = this.acts.then(() => this.tour?.perform(event.act, run.turn, run.stop.signal)).catch(() => false);
    }
  }

  private finish(run: Run, stopped: boolean): void {
    if (this.run !== run) return;
    this.run = undefined;
    clearInterval(this.clockTimer);
    this.draft.set('');
    this.stopped.set(stopped);
    this.mode.set('done');
    this.say(stopped ? TEXT.stopped : TEXT.done);
    if (stopped) this.announced.set(TEXT.stopped);
    if (stopped) this.cardOpen.set(this.answer() !== '');
    this.doneTimer = setTimeout(() => {
      this.mode.set('compose');
      // Only someone who was in the bar already is put back into its text box.
      if (this.focusInside()) setTimeout(() => this.askField()?.nativeElement.focus());
      else this.stay();
    }, DONE_MS);
  }

  private say(line: string, acting = false): void {
    if (line !== this.line()) this.lineTurn.update((turn) => !turn);
    this.line.set(line);
    this.acting.set(acting);
    if (this.running()) this.announced.set(line);
  }

  private createTour(): Tour {
    return createTour({
      goTo: async (path, page, section, heading) => {
        const signal = this.run?.stop.signal;
        this.say(TEXT.goingTo(PAGE_NAMES[page] ?? PAGE_NAMES['blog']), true);
        if (!(await this.open(path)) || signal?.aborted) return false;
        await showSection(section, heading);
        return true;
      },
      openQuestion: async (id) => {
        const signal = this.run?.stop.signal;
        if (!(await this.open('/support')) || signal?.aborted) return false;
        this.say(TEXT.opening(questionText(id) ?? ''), true);
        return (await openQuestion(id)) !== null;
      },
      offer: (link) => {
        this.offer.set(link && { ...link, state: 'waiting' });
        if (!link) return;
        this.say(TEXT.asking);
        this.cardOpen.set(true);
      },
      offered: () => {
        const offer = this.offer();
        return offer ? linkUrl(offer) : '';
      },
      openTab: (url) => {
        const tab = window.open(url, '_blank');
        if (!tab) return false;
        tab.opener = null;
        return true;
      },
    });
  }

  private async open(path: string): Promise<boolean> {
    if (this.router.url.split(/[?#]/)[0] !== path) await this.router.navigateByUrl(path);
    return pageReady();
  }
}
