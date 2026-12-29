import { isPlatformBrowser } from '@angular/common';
import { Directive, ElementRef, NgZone, OnDestroy, PLATFORM_ID, afterNextRender, inject } from '@angular/core';

/** How long the bars wait at zero, and how long the finished bars stay up. */
const START_MS = 500;
const REST_MS = 3000;

/** The label as it reads part-way: "0,47 s" at 0.2 seconds is "0,20 s". Keeps the language's separator, decimals and unit. */
export function timeAt(label: string, seconds: number): string {
  return label.replace(/\d+(?:([.,])(\d+))?/, (_number, separator = '.', decimals = '') => {
    const step = 10 ** decimals.length;
    return (Math.floor(seconds * step + 1e-6) / step).toFixed(decimals.length).replace('.', separator);
  });
}

/**
 * Grows every .rn-time bar inside from zero in real time, with its label counting along.
 * One clock drives both, so a bar and its number stop together. Outside a run the page
 * shows the finished bars: before hydration, off screen, and under reduced motion.
 */
@Directive({ selector: '[rnSpeedBars]', standalone: true })
export class SpeedBarsDirective implements OnDestroy {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly zone = inject(NgZone);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  private bars: { seconds: number; label: HTMLElement; text: string }[] = [];
  private longest = 0;
  private visible = false;
  private frame = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private observer?: IntersectionObserver;
  private calm?: MediaQueryList;

  constructor() {
    afterNextRender(() => this.zone.runOutsideAngular(() => this.watch()));
  }

  ngOnDestroy(): void {
    if (!this.browser) return;
    this.observer?.disconnect();
    this.calm?.removeEventListener('change', this.restart);
    this.stop();
  }

  /** Draws the bars as they stand this many seconds into a run. */
  drawAt(seconds: number): void {
    this.host.style.setProperty('--clock', seconds.toFixed(3));
    for (const bar of this.bars) bar.label.dataset['now'] = timeAt(bar.text, Math.min(seconds, bar.seconds));
  }

  /** Ends any run and shows the finished bars. */
  stop(): void {
    clearTimeout(this.timer);
    cancelAnimationFrame(this.frame);
    this.host.style.removeProperty('--clock');
    for (const bar of this.bars) delete bar.label.dataset['now'];
  }

  private watch(): void {
    this.bars = Array.from(this.host.querySelectorAll<HTMLElement>('.rn-time'), (bar) => {
      const label = bar.nextElementSibling as HTMLElement;
      return { seconds: Number(bar.style.getPropertyValue('--t')), label, text: label.textContent ?? '' };
    });
    this.longest = Math.max(0, ...this.bars.map((bar) => bar.seconds));
    this.calm = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.calm.addEventListener('change', this.restart);
    this.observer = new IntersectionObserver((entries) => {
      this.visible = entries[entries.length - 1].isIntersecting;
      this.restart();
    });
    this.observer.observe(this.host);
  }

  private readonly restart = (): void => {
    this.stop();
    if (!this.visible || this.calm?.matches) return;
    this.drawAt(0);
    this.timer = setTimeout(() => {
      this.frame = requestAnimationFrame((start) => this.run(start, start));
    }, START_MS);
  };

  private run(start: number, now: number): void {
    const seconds = (now - start) / 1000;
    if (seconds >= this.longest) {
      this.stop();
      this.timer = setTimeout(this.restart, REST_MS);
      return;
    }
    this.drawAt(seconds);
    this.frame = requestAnimationFrame((next) => this.run(start, next));
  }
}
