import { Component, computed, input } from '@angular/core';

type LoaderTheme = 'light' | 'dark';
type DotShape = 'square' | 'rounded' | 'circle';

const RADIUS: Readonly<Record<DotShape, string>> = { square: '1px', rounded: '3px', circle: '50%' };

/** F, S and B in pixels, one after the other, while something loads. The motion is all in the styles. */
@Component({
  selector: 'app-pixel-loader',
  standalone: true,
  templateUrl: './pixel-loader.component.html',
  styleUrl: './pixel-loader.component.scss',
})
export class PixelLoaderComponent {
  readonly accent = input('var(--primary)');
  /** What the letters stand on: the pixels at rest are a little stronger on dark. */
  readonly theme = input<LoaderTheme>('light');
  /** At 60 a pixel is 12px and a letter 42 by 72. */
  readonly size = input(60);
  readonly dotShape = input<DotShape>('square');

  protected readonly radius = computed(() => RADIUS[this.dotShape()]);
  /** Three across and five down. */
  protected readonly dots = Array.from({ length: 15 }, (_, index) => index);
}
