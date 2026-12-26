import {
  AfterViewInit,
  Component,
  ElementRef,
  Input,
  NgZone,
  OnChanges,
  OnDestroy,
  QueryList,
  ViewChild,
  ViewChildren,
  inject,
} from '@angular/core';
import { PIXEL_COUNT, PIXEL_FAINT, pixelFrame, pixelOpacity, pixelScale } from './pixel-frame';

type LoaderTheme = 'light' | 'dark';
type DotShape = 'square' | 'rounded' | 'circle';

const BASE_SIZE = 60;

@Component({
  selector: 'app-pixel-loader',
  standalone: true,
  templateUrl: './pixel-loader.component.html',
  styleUrl: './pixel-loader.component.scss',
})
export class PixelLoaderComponent implements AfterViewInit, OnChanges, OnDestroy {
  private readonly zone = inject(NgZone);

  @Input() accent = '#FB923C';
  @Input() theme: LoaderTheme = 'light';
  @Input() size = BASE_SIZE;
  @Input() speed = 1;
  @Input() dotShape: DotShape = 'square';

  @ViewChild('root') private root?: ElementRef<HTMLElement>;
  @ViewChildren('dotEl') private dotEls?: QueryList<ElementRef<HTMLElement>>;

  readonly dots = Array.from({ length: PIXEL_COUNT }, (_, index) => index);

  private readonly amounts: number[] = [];
  private rafId?: number;
  private startedAt = 0;
  private viewReady = false;

  ngAfterViewInit(): void {
    this.viewReady = true;
    this.applyStaticStyles();
    this.zone.runOutsideAngular(() => this.startAnimation());
  }

  ngOnChanges(): void {
    if (!this.viewReady) return;
    this.applyStaticStyles();
  }

  ngOnDestroy(): void {
    if (this.rafId !== undefined && typeof window !== 'undefined') {
      window.cancelAnimationFrame(this.rafId);
    }
  }

  private startAnimation(): void {
    if (typeof window === 'undefined') return;
    this.startedAt = performance.now();

    const tick = (now: number) => {
      this.draw(now);
      this.rafId = window.requestAnimationFrame(tick);
    };

    this.rafId = window.requestAnimationFrame(tick);
  }

  private draw(now: number): void {
    const dots = this.dotEls?.toArray() ?? [];
    if (!dots.length) return;

    const amounts = pixelFrame(Math.max(0, now - this.startedAt) * this.normalizedSpeed, this.amounts);
    const faint = this.theme === 'dark' ? PIXEL_FAINT.dark : PIXEL_FAINT.light;

    dots.forEach((dotRef, index) => this.applyDotFrame(dotRef.nativeElement, faint, amounts[index] ?? 0));
  }

  private applyDotFrame(dot: HTMLElement, faint: number, amount: number): void {
    dot.style.opacity = pixelOpacity(amount, faint).toFixed(3);
    dot.style.transform = `scale(${pixelScale(amount).toFixed(3)})`;
    dot.style.background = this.accent;
    dot.style.boxShadow =
      amount > 0.04
        ? `0 0 ${(4.5 * amount).toFixed(1)}px ${this.accent}44, 0 0 ${(1.75 * amount).toFixed(1)}px ${this.accent}66`
        : 'none';
  }

  private applyStaticStyles(): void {
    const root = this.root?.nativeElement;
    if (root) {
      root.style.transform = `scale(${this.normalizedSize / BASE_SIZE})`;
    }

    const borderRadius = this.borderRadius;
    this.dotEls?.forEach((dotRef) => {
      const dot = dotRef.nativeElement;
      dot.style.borderRadius = borderRadius;
      dot.style.background = this.accent;
    });
  }

  private get normalizedSize(): number {
    return Number.isFinite(this.size) && this.size > 0 ? this.size : BASE_SIZE;
  }

  private get normalizedSpeed(): number {
    return Number.isFinite(this.speed) && this.speed > 0 ? this.speed : 1;
  }

  private get borderRadius(): string {
    if (this.dotShape === 'circle') return '50%';
    if (this.dotShape === 'rounded') return '3px';
    return '1px';
  }
}
