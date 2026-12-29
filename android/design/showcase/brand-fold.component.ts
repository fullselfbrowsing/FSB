import {
  Component,
  DOCUMENT,
  ElementRef,
  HostListener,
  OnDestroy,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';

import { DepthStateService } from '../depth/depth-state.service';

/* One word of the name: its initial, which turns into that part of the mark, and the
   letters after it, which fold away. `gradient` counts the tail letters drawn in the
   brand gradient ("elf" of Self, as the Home hero set it). */
interface BrandWord {
  readonly key: 'f' | 's' | 'b';
  readonly initial: string;
  readonly tail: readonly string[];
  readonly gradient: number;
}

const WORDS: readonly BrandWord[] = [
  { key: 'f', initial: 'F', tail: [...'ull '], gradient: 0 },
  { key: 's', initial: 'S', tail: [...'elf-'], gradient: 3 },
  { key: 'b', initial: 'B', tail: [...'rowsing'], gradient: 0 },
];

/* How long the intro shows the whole name before it folds into the mark. */
const HOLD_MS = 2200;
/* A second measure once web fonts have usually settled, for browsers whose
   document.fonts.ready resolves before the faces in use have loaded. */
const LATE_MEASURE_MS = 700;

/* The Home brand in the nav: "Full Self-Browsing" folding into the FSB mark.
   The name shows on the intro plane for HOLD_MS, then folds; leaving the intro folds
   it at once, coming back opens it for another hold, and hovering the logo (or
   reaching it with the keyboard) opens it while the pointer or focus is there.
   `is-moved` arms the one-shot flourishes only after the first fold, so a fresh
   load starts quietly on the whole name.

   The parts of the mark are the shared wordmark (src/styles/fsb-wordmark.css), each
   alone in its own .fsb-row so it can trade places with its letter; the hidden
   .fsbx-ref copy is the whole mark, used to land the folded B where the B of the
   real mark sits. tests/fsb-wordmark-parity.test.js knows this one split.

   Prerender renders the whole name (`is-full`), which needs no measuring: until the
   browser measures, the widths fall back to auto. */
@Component({
  selector: 'a[appBrandFold]',
  standalone: true,
  templateUrl: './brand-fold.component.html',
  styleUrl: './brand-fold.component.scss',
  host: {
    class: 'fsb-brand',
    '[class.is-full]': 'full()',
    '[class.is-mark]': '!full()',
    '[class.is-moved]': 'moved()',
    '[attr.aria-label]': 'name',
  },
})
export class BrandFoldComponent implements OnDestroy {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly doc = inject(DOCUMENT);
  private readonly depth = inject(DepthStateService);

  readonly name = 'Full Self-Browsing';
  readonly words = WORDS;

  private readonly hover = signal(false);
  /* null until the browser starts the first hold: prerender keeps the whole name. */
  private readonly hold = signal<boolean | null>(null);
  private readonly moved$ = signal(false);
  readonly full = computed(() => ((this.depth.active() ?? 0) === 0 && this.hold() !== false) || this.hover());
  readonly moved = this.moved$.asReadonly();

  private plane = 0;
  private holdTimer?: ReturnType<typeof setTimeout>;
  private measureTimer?: ReturnType<typeof setTimeout>;
  private dy = 0;
  private live = false;

  constructor() {
    effect(() => {
      if (!this.full()) this.moved$.set(true);
    });
    effect(() => {
      const next = this.depth.active() ?? 0;
      const was = this.plane;
      this.plane = next;
      if (!this.live) return;
      if (next === 0 && was !== 0) this.startHold();
      else if (next !== 0) this.endHold();
    });
    afterNextRender(() => {
      this.live = true;
      this.startHold();
      this.measure();
      this.doc.fonts?.ready.then(() => this.measure()).catch(() => undefined);
      this.measureTimer = setTimeout(() => this.measure(), LATE_MEASURE_MS);
    });
  }

  ngOnDestroy(): void {
    if (this.holdTimer) clearTimeout(this.holdTimer);
    if (this.measureTimer) clearTimeout(this.measureTimer);
  }

  @HostListener('mouseenter')
  onEnter(): void {
    this.hover.set(true);
  }

  @HostListener('mouseleave')
  @HostListener('blur')
  onLeave(): void {
    this.hover.set(false);
  }

  /* Keyboard focus only: a click also focuses the link, and that focus outlives the pointer. */
  @HostListener('focus')
  onFocus(): void {
    if (this.host.nativeElement.matches?.(':focus-visible')) this.hover.set(true);
  }

  @HostListener('window:resize')
  onResize(): void {
    if (this.live) this.measure();
  }

  isGradient(word: BrandWord, index: number): boolean {
    return index < word.gradient;
  }

  private startHold(): void {
    if (this.holdTimer) clearTimeout(this.holdTimer);
    this.hold.set(true);
    this.holdTimer = setTimeout(() => this.hold.set(false), HOLD_MS);
  }

  private endHold(): void {
    if (this.holdTimer) clearTimeout(this.holdTimer);
    this.holdTimer = undefined;
    this.hold.set(false);
  }

  /* Natural widths of every tail and of both layers of every initial, the gradient
     offsets for Self, and how far the folded B sits from the real mark's B. Layout
     widths (computed style), not boxes: the layers carry transforms mid-fold. */
  private measure(): void {
    const root = this.host.nativeElement.querySelector<HTMLElement>('.fsbx');
    if (!root) return;
    const view = this.doc.defaultView;
    if (!view) return;
    const width = (el: Element | null): number => (el ? parseFloat(view.getComputedStyle(el).width) || 0 : 0);
    root.querySelectorAll<HTMLElement>('.fsbx-tail').forEach((tail) => {
      tail.style.setProperty('--w', `${width(tail.firstElementChild).toFixed(3)}px`);
    });
    root.querySelectorAll<HTMLElement>('.fsbx-cap').forEach((cap) => {
      cap.style.setProperty('--tw', `${width(cap.querySelector('.fsbx-t')).toFixed(3)}px`);
      cap.style.setProperty('--mw', `${width(cap.querySelector('.fsbx-m')).toFixed(3)}px`);
    });
    const self = root.querySelector<HTMLElement>('.fsbx-ws');
    if (self) {
      let x = width(self.querySelector('.fsbx-t'));
      self.querySelectorAll<HTMLElement>('.fsbx-g').forEach((letter) => {
        letter.style.setProperty('--gx', `${x.toFixed(3)}px`);
        x += width(letter);
      });
      self.style.setProperty('--gw', `${x.toFixed(3)}px`);
    }
    const ref = this.host.nativeElement.querySelector('.fsbx-ref .fsb-b');
    const mine = root.querySelector('.fsbx-cb .fsb-b');
    if (ref && mine) {
      const dy = this.dy + ref.getBoundingClientRect().bottom - mine.getBoundingClientRect().bottom;
      this.dy = Math.round(dy * 100) / 100;
      root.style.setProperty('--dy', `${this.dy}px`);
    }
  }
}
