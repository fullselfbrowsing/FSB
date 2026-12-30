import { TestBed } from '@angular/core/testing';
import { GRIP } from './globe-motion';
import { GlobeVisualizationService } from './globe-visualization.service';
import { GlobeRegion } from './globe-visualization.types';

const region: GlobeRegion = { lon: 90, lat: 0, spread: 0, count: 1 };

describe('Globe size', () => {
  let box: HTMLElement;
  let canvas: HTMLCanvasElement;
  let grip: HTMLElement;
  let stop: ReturnType<GlobeVisualizationService['setupGlobe']>;

  beforeEach(() => {
    box = document.createElement('div');
    box.style.cssText = 'position:absolute;top:0;left:0;width:700px;height:300px';
    canvas = document.createElement('canvas');
    canvas.style.cssText = 'position:absolute;width:100%;height:100%';
    grip = document.createElement('span');
    box.append(canvas, grip);
    document.body.append(box);
    spyOn(window, 'fetch').and.resolveTo(new Response(null, { status: 404 }));
  });

  afterEach(() => {
    stop?.();
    box.remove();
  });

  const setup = (animate: boolean, interactive = true) => {
    stop = TestBed.inject(GlobeVisualizationService).setupGlobe(canvas, [region], () => 0.5, animate, { interactive, grip });
  };
  const gripWidth = () => parseFloat(grip.style.width);
  const drawn = () => {
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
    return data.some(value => value > 0);
  };
  // Size observers report after the frame's callbacks, so the second frame has seen them.
  const observed = () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

  for (const animate of [true, false]) {
    it(`follows its box without a window resize, ${animate ? 'while turning' : 'under reduced motion'}`, async () => {
      setup(animate);
      expect(gripWidth()).toBeCloseTo(2 * GRIP * 300 * 0.365, 1);
      box.style.height = '600px';
      await observed();
      expect(gripWidth()).toBeCloseTo(2 * GRIP * 600 * 0.365, 1);
      expect(canvas.height).toBe(Math.round(600 * Math.min(window.devicePixelRatio, 2)));
      expect(drawn()).toBeTrue();
    });
  }

  it('leaves the box alone once it is stopped', async () => {
    setup(true);
    stop!();
    const before = gripWidth();
    box.style.height = '600px';
    await observed();
    expect(gripWidth()).toBe(before);
  });

  it('keeps the weight of its lines as it grows, except on the decorative globe', () => {
    const context = canvas.getContext('2d')!;
    let widths: number[] = [];
    spyOn(context, 'stroke').and.callFake(() => { widths.push(context.lineWidth); });
    const meridian = (height: number, interactive: boolean) => {
      box.style.height = `${height}px`;
      widths = [];
      setup(false, interactive);
      stop!();
      return widths[0];
    };
    expect(meridian(300, true)).toBeCloseTo(0.7, 2);
    expect(meridian(700, true)).toBeCloseTo(0.7 * 700 * 0.365 / 181, 2);
    expect(meridian(700, false)).toBeCloseTo(0.7, 2);
  });
});
