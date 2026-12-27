import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  NgZone,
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
import { askAssistant, assistantStatus } from './assistant-client';
import { AssistantEvent, LIMITS, LINKS, PAGE_NAMES, Turn, pageOfPath } from './assistant-contract';
import { openQuestion, pageReady, questionText, sectionShown, showSection } from './assistant-pointer';
import { MicOff, TEXT, micText, problemText } from './assistant-text';
import { OfferedLink, Tour, createTour, linkUrl } from './assistant-tour';
import type { Sentence, Voice, VoiceEvents } from './assistant-voice';

type Mode = 'compose' | 'run' | 'steer' | 'done';
/* Off, saying first where the words go, waiting for the browser's permission, or listening. */
type Mic = 'off' | 'card' | 'starting' | 'on';

type Offer = OfferedLink & { readonly state: 'waiting' | 'opened' | 'blocked' | 'closed' };

interface Run {
  readonly turn: string;
  readonly question: string;
  readonly spoken: boolean;
  readonly stop: AbortController;
  /* The card shows this question's answer now, not the one before. */
  onCard: boolean;
}

const SUMMONED_MS = 5000;
const DONE_MS = 1600;
const KEPT_TURNS = 12;
/* So many sentences in a row for somebody else, and the microphone goes off. */
const PASSED_OVER = 8;

/* The website assistant's bar: a text box at the bottom edge that becomes a status pill
   while the assistant works, with its answer in a card above. It is the autopilot's bar
   from the extension, drawn on the site (design-system/surfaces/showcase.md). On Support
   it is always there; elsewhere hovering or focusing the brand in the nav brings it for a
   few seconds. The shell loads it, on the English site only. A visitor can also speak:
   while the microphone is on, the pill shows what it hears in the place of the text box,
   and every finished sentence is a question. */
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
    '[class.on-orange]': 'onOrange()',
    '(pointerenter)': 'inside.set(true)',
    '(pointerleave)': 'inside.set(false); stay()',
    '(focusin)': 'focusInside.set(true)',
    '(focusout)': 'focusInside.set(false); stay()',
    '(document:pointerdown)': 'onPointerDown($event)',
    '(document:keydown.escape)': 'dismiss(true)',
    '(document:visibilitychange)': 'onVisibility()',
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
  readonly acting = signal(false);
  readonly stopped = signal(false);
  readonly seconds = signal(0);
  readonly answer = signal('');
  /* The words the answer is for, when they were spoken: recognition can get one wrong. */
  readonly heard = signal('');
  readonly offer = signal<Offer | null>(null);
  readonly turns = signal<readonly Turn[]>([]);
  readonly historyOpen = signal(false);
  readonly cardOpen = signal(false);
  readonly announced = signal('');
  readonly inside = signal(false);
  readonly focusInside = signal(false);
  readonly canListen = signal(false);
  readonly mic = signal<Mic>('off');
  /* Why the microphone is off. The card keeps its words while it closes. */
  readonly micNote = signal('');
  readonly micNoteOpen = signal(false);
  readonly hearing = signal(false);
  /* What the visitor says, while it has the status line. */
  readonly said = signal('');
  readonly lost = signal(false);
  private readonly summoned = signal(false);

  private readonly router = inject(Router);
  private readonly depth = inject(DepthStateService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly zone = inject(NgZone);
  private readonly path = signal(this.router.url);
  private readonly askField = viewChild<ElementRef<HTMLInputElement>>('ask');
  private readonly steerField = viewChild<ElementRef<HTMLInputElement>>('steer');
  private readonly mainButton = viewChild<ElementRef<HTMLElement>>('main');
  private readonly micButton = viewChild<ElementRef<HTMLElement>>('micButton');
  private readonly startButton = viewChild<ElementRef<HTMLElement>>('start');

  readonly running = computed(() => this.mode() === 'run' || this.mode() === 'steer');
  readonly listening = computed(() => this.mic() === 'starting' || this.mic() === 'on');
  readonly view = computed(() => (this.mode() === 'compose' && this.listening() ? 'listen' : this.mode()));
  readonly micCard = computed(() => this.mic() === 'card' || this.micNoteOpen());
  readonly status = computed(() => {
    if (this.view() !== 'listen') return this.line();
    if (this.mic() === 'starting') return TEXT.micAllow;
    if (this.lost()) return TEXT.sayAgain;
    return this.offer()?.state === 'waiting' ? TEXT.pressOpen : TEXT.listening;
  });
  readonly onSupport = computed(() => pageOfPath(this.path()) === 'support');
  /* The Concierge page is the site's orange itself: an orange button would vanish into it. */
  readonly onOrange = computed(() => pageOfPath(this.path()) === 'concierge');
  /* The last plane of Support is the site index: a list of links the bar would cover. */
  private readonly atIndex = computed(() => {
    const active = this.depth.active();
    return active !== null && active > 0 && active === document.querySelectorAll('.fsb-depth-layer').length - 1;
  });
  readonly shown = computed(
    () =>
      this.available() &&
      (this.running() || this.listening() || this.cardOpen() || this.historyOpen() || this.micCard() || this.summoned() || this.inside() || this.focusInside() || (this.onSupport() && !this.atIndex())),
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

  /* A file of its own, for those who want to speak. The spec puts another in its place. */
  loadVoice = (): Promise<Pick<typeof import('./assistant-voice'), 'startVoice'>> => import('./assistant-voice');
  private voiceFile?: Awaited<ReturnType<typeof this.loadVoice>>;
  private voice?: Voice;
  private micAgreed = false;
  private passedOver = 0;

  constructor() {
    this.router.events
      .pipe(filter((event): event is NavigationEnd => event instanceof NavigationEnd), takeUntilDestroyed())
      .subscribe((event) => this.path.set(event.urlAfterRedirects));
    effect(() => {
      if (this.summons() > 0) this.stay();
    });
    afterNextRender(async () => {
      const { available, voice } = await assistantStatus();
      this.canListen.set(voice && typeof AudioWorkletNode === 'function' && typeof navigator.mediaDevices?.getUserMedia === 'function');
      this.available.set(available);
    });
    inject(DestroyRef).onDestroy(() => {
      this.voice?.stop();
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

  /** The round button: sends, steers, or turns the microphone off. */
  press(): void {
    if (this.listening()) this.mute();
    else if (this.running()) this.steer();
    else this.submit();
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
      return this.focus(this.steerField);
    }
    const extra = this.draft().trim();
    if (!extra || !this.run) return this.leaveSteer();
    this.askAlso(extra);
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
    if (run.onCard) this.offer.set(null);
    this.finish(run, true);
  }

  /** The mic in the text box. Its first press in a visit says where the words will go. */
  pressMic(): void {
    if (this.micAgreed) return void this.listen();
    this.historyOpen.set(false);
    this.micNote.set('');
    this.micNoteOpen.set(false);
    this.mic.set('card');
    // By the time Start is pressed, the file is here.
    this.loadVoice().then((file) => (this.voiceFile = file), () => undefined);
    this.focus(this.startButton);
  }

  async listen(): Promise<void> {
    this.micAgreed = true;
    this.historyOpen.set(false);
    this.micNoteOpen.set(false);
    this.mic.set('starting');
    this.focus(this.mainButton);
    try {
      const { startVoice } = this.voiceFile ?? (await this.loadVoice());
      // The red square may have been pressed meanwhile, and then the mic again.
      if (this.mic() !== 'starting' || this.voice) return;
      // Fifty times a second a piece of sound comes in. Angular only hears of what it means.
      this.voice = this.zone.runOutsideAngular(() => startVoice(this.voiceEvents()));
    } catch {
      this.mute('failed');
    }
  }

  /** Turns the microphone off, and says why when it was not the visitor's own doing. */
  mute(why?: MicOff): void {
    this.voice?.stop();
    this.voice = undefined;
    this.passedOver = 0;
    this.mic.set('off');
    this.hearing.set(false);
    this.lost.set(false);
    this.said.set('');
    this.announced.set(why ? micText(why) : TEXT.micOff);
    if (why) {
      this.historyOpen.set(false);
      this.micNote.set(micText(why));
      this.micNoteOpen.set(true);
    }
    this.stay();
  }

  about(event: MouseEvent): void {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    void this.router.navigateByUrl('/concierge');
  }

  toggleHistory(): void {
    this.historyOpen.update((open) => !open);
    this.cardOpen.set(false);
    this.micNoteOpen.set(false);
  }

  showTurn(turn: Turn): void {
    this.answer.set(turn.a);
    this.heard.set('');
    this.offer.set(null);
    this.historyOpen.set(false);
    this.cardOpen.set(true);
    this.askField()?.nativeElement.focus();
  }

  /** Escape, or a press anywhere else: the cards go, a running answer and the microphone do not. */
  dismiss(byKey = false): void {
    if (this.mic() === 'card') {
      this.mic.set('off');
      if (byKey) this.focus(this.micButton);
      return;
    }
    if (this.micNoteOpen()) return this.micNoteOpen.set(false);
    if (this.mode() === 'steer') return this.leaveSteer();
    this.historyOpen.set(false);
    if (!this.running()) this.cardOpen.set(false);
  }

  onPointerDown(event: Event): void {
    if (!event.composedPath().includes(this.host.nativeElement)) this.dismiss();
  }

  /** A tab nobody looks at does not listen. */
  onVisibility(): void {
    if (document.hidden && this.mic() === 'on') this.mute('left');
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

  private voiceEvents(): VoiceEvents {
    const inside = <Args extends unknown[]>(run: (...args: Args) => void) => (...args: Args): void => this.zone.run(() => run(...args));
    return {
      asked: () => !this.run && /\?["”')\]]*$/.test(this.turns().at(-1)?.a.trim() ?? ''),
      open: inside(() => {
        if (document.hidden) return this.mute('left');
        this.mic.set('on');
        this.announced.set(TEXT.listening);
      }),
      hearing: inside((on) => {
        this.hearing.set(on);
        if (on) this.lost.set(false);
      }),
      words: inside((words) => this.said.set(words)),
      sentence: inside((kind, words) => this.hear(kind, words)),
      off: inside((why) => this.mute(why)),
    };
  }

  private hear(kind: Sentence, words: string): void {
    this.said.set(kind === 'question' ? words : '');
    this.lost.set(kind === 'lost');
    if (kind === 'question') this.askAlso(words, true);
    else if (kind === 'stop') this.stop();
    else if (kind === 'bye') this.mute();
  }

  /** Asks, together with the question at work: its unfinished answer is dropped. */
  private askAlso(words: string, spoken = false): void {
    void this.ask((this.run ? `${this.run.question}\n${words}` : words).slice(-LIMITS.QUESTION_CHARS), spoken);
  }

  private async ask(question: string, spoken = false): Promise<void> {
    this.run?.stop.abort();
    if (this.run) this.tour?.delivered(this.run.turn, 'interrupted');
    clearTimeout(this.doneTimer);
    const run: Run = { turn: crypto.randomUUID(), question, spoken, stop: new AbortController(), onCard: false };
    this.run = run;
    this.acts = Promise.resolve();
    this.tour ??= this.createTour();
    this.draft.set('');
    this.stopped.set(false);
    this.micNoteOpen.set(false);
    // What was heard may not be for the assistant. Until that is clear, the last answer stays.
    if (!spoken) this.clearCard(run);
    this.seconds.set(0);
    clearInterval(this.clockTimer);
    this.clockTimer = setInterval(() => this.seconds.update((n) => n + 1), 1000);
    this.mode.set('run');
    this.say(TEXT.thinking);

    const end: { problem?: string; ignored?: boolean } = {};
    const place = { page: pageOfPath(this.router.url), section: sectionShown(this.depth.active()) };
    await askAssistant({ question, history: this.turns(), spoken, ...place }, run.stop.signal, (event) => {
      if (event.event === 'error') end.problem = event.reason;
      else if (event.event === 'done') end.ignored = event.ignored;
      else this.take(event, run);
    });
    // What the assistant shows may still be on its way when its last word is in.
    await this.acts;
    if (run !== this.run || run.stop.signal.aborted) return;
    if (end.ignored) return this.passOver(run);
    this.passedOver = 0;
    this.clearCard(run);
    if (end.problem && !this.answer() && !this.offer()) this.answer.set(problemText(end.problem));
    else this.turns.update((turns) => [...turns, { q: question, a: this.answer() || TEXT.here }].slice(-KEPT_TURNS));
    if (!this.answer()) this.answer.set(TEXT.here);
    this.cardOpen.set(true);
    // Every further sentence would be refused as well. The card says why.
    const usedUp = spoken && (end.problem === 'daily_limit' || end.problem === 'spend_cap_reached');
    if (usedUp) this.mute();
    this.announced.set(usedUp ? `${this.answer()} ${TEXT.micOff}.` : this.answer());
    this.tour.delivered(run.turn, 'completed');
    this.finish(run, false);
  }

  /** Makes room on the card for what this question brings. */
  private clearCard(run: Run): void {
    if (run.onCard) return;
    run.onCard = true;
    this.answer.set('');
    this.heard.set(run.spoken ? run.question : '');
    this.offer.set(null);
    this.historyOpen.set(false);
    this.cardOpen.set(false);
  }

  /** It was said in the room, not to the assistant: nothing of it stays. */
  private passOver(run: Run): void {
    this.run = undefined;
    clearInterval(this.clockTimer);
    this.unsay();
    if (run.onCard) this.cardOpen.set(false);
    this.mode.set('compose');
    this.passedOver += 1;
    if (this.passedOver >= PASSED_OVER) this.mute('not_for_me');
  }

  /** Gives the status line back, unless the visitor goes on speaking. */
  private unsay(): void {
    if (!this.hearing()) this.said.set('');
  }

  private take(event: AssistantEvent, run: Run): void {
    this.unsay();
    if (event.event === 'step') {
      const line = event.step === 'searching' ? TEXT.searching : event.step === 'reading' ? TEXT.reading(event.title ?? '') : TEXT.thinking;
      this.say(line, event.step !== 'answering');
    } else if (event.event === 'text') {
      this.clearCard(run);
      this.answer.set(event.text);
      this.cardOpen.set(event.text !== '' || this.offer() !== null);
    } else if (event.event === 'act') {
      this.clearCard(run);
      this.acts = this.acts.then(() => this.tour?.perform(event.act, run.turn, run.stop.signal)).catch(() => false);
    }
  }

  private finish(run: Run, stopped: boolean): void {
    if (this.run !== run) return;
    this.run = undefined;
    clearInterval(this.clockTimer);
    this.draft.set('');
    this.unsay();
    this.stopped.set(stopped);
    this.mode.set('done');
    this.say(stopped ? TEXT.stopped : TEXT.done);
    if (stopped) this.announced.set(TEXT.stopped);
    if (stopped && run.onCard) this.cardOpen.set(this.answer() !== '');
    this.doneTimer = setTimeout(() => {
      this.mode.set('compose');
      // Only someone who was in the bar already is put back into its text box.
      if (this.focusInside() && !this.listening()) this.focus(this.askField);
      else this.stay();
    }, DONE_MS);
  }

  private say(line: string, acting = false): void {
    this.line.set(line);
    this.acting.set(acting);
    // The microphone would hear a screen reader read every step.
    if (this.running() && !this.listening()) this.announced.set(line);
  }

  /** Moves the focus to what is shown next. It takes none before that. */
  private focus(target: () => ElementRef<HTMLElement> | undefined): void {
    afterNextRender(() => target()?.nativeElement.focus(), { injector: this.injector });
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
