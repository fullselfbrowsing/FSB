import { TestBed } from '@angular/core/testing';
import { closestRegion } from './globe-hover';
import { GlobeVisualizationService } from './globe-visualization.service';
import { GlobeRegion } from './globe-visualization.types';

const city: GlobeRegion = {
  lon: 90, lat: 0, spread: 0, count: 2,
  tooltip: { place: 'Bengaluru, India', users: 'Users (approx.): 41' },
};
const other = { ...city, lon: 15, tooltip: { place: 'Frankfurt, Germany', users: 'Users (approx.): 24' } };

describe('Globe pin selection', () => {
  it('measures the segment interior and both endpoints in CSS pixels', () => {
    const probes = [{ region: city, base: { x: 0, y: 0, z: -0.5 }, tip: { x: 60, y: 0 } }];
    expect(closestRegion({ x: 30, y: 22 }, probes)).toBe(city);
    expect(closestRegion({ x: 30, y: 23 }, probes)).toBeUndefined();
    expect(closestRegion({ x: -23, y: 0 }, probes)).toBeUndefined();
    expect(closestRegion({ x: 82, y: 0 }, probes)).toBe(city);
    expect(closestRegion({ x: 83, y: 0 }, probes)).toBeUndefined();
  });

  it('ignores back-facing pins and resolves overlaps by distance, then depth', () => {
    const cursor = { x: 0, y: 0 };
    const pin = (region: GlobeRegion, x: number, z: number) => ({ region, base: { x, y: 0, z }, tip: { x, y: 0 } });
    expect(closestRegion(cursor, [pin(city, 0, 0.01)])).toBeUndefined();
    expect(closestRegion(cursor, [pin(city, 1, -0.1), pin(other, 2, -0.9)])).toBe(city);
    expect(closestRegion(cursor, [pin(city, 1, -0.1), pin(other, 1, -0.9)])).toBe(other);
  });
});

describe('Globe tooltip in a static rendering', () => {
  let mount: HTMLElement;
  let canvas: HTMLCanvasElement;
  let grip: HTMLElement;
  let tooltip: HTMLElement;
  let stop: ReturnType<GlobeVisualizationService['setupGlobe']>;

  beforeEach(() => {
    mount = document.createElement('div');
    canvas = document.createElement('canvas');
    grip = document.createElement('span');
    tooltip = document.createElement('div');
    tooltip.append(document.createElement('bdi'), document.createElement('span'));
    tooltip.hidden = true;
    mount.append(canvas, grip, tooltip);
    spyOn(canvas, 'getBoundingClientRect').and.returnValue(new DOMRect(0, 0, 400, 400));
    spyOn(window, 'fetch').and.resolveTo(new Response(null, { status: 404 }));
  });

  afterEach(() => stop?.());

  function setup(interactive = true, fine = true): void {
    const media = window.matchMedia('(any-pointer: fine)');
    spyOnProperty(media, 'matches').and.returnValue(fine);
    spyOn(window, 'matchMedia').and.returnValue(media);
    stop = TestBed.inject(GlobeVisualizationService).setupGlobe(
      canvas, [city, other], () => 0.5, false, { grip, tooltip, interactive }
    );
  }

  function move(target: HTMLElement, pointerType = 'mouse', buttons = 0): void {
    target.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: 200, clientY: 200, pointerType, buttons }));
  }

  it('uses the actual count, highlights the cluster and rechecks a stationary pointer on data refresh', () => {
    const ctx = canvas.getContext('2d')!;
    const strokes: number[] = [];
    spyOn(ctx, 'stroke').and.callFake(() => strokes.push(ctx.lineWidth));
    setup();
    move(grip);
    expect(tooltip.hidden).toBeFalse();
    expect(tooltip.querySelector('bdi')?.textContent).toBe(city.tooltip!.place);
    expect(tooltip.querySelector('span')?.textContent).toBe(city.tooltip!.users);
    expect(strokes.slice(-4).map(width => width.toFixed(2))).toEqual(['1.45', '1.45', '0.90', '0.90']);
    stop?.update([{ ...city, tooltip: other.tooltip }]);
    expect(tooltip.textContent).toContain(other.tooltip.users);
    stop?.update([{ ...city, lon: -90 }]);
    expect(tooltip.hidden).toBeTrue();
  });

  it('dismisses on press and exit, ignores touch and pressed moves, and unhooks on teardown', () => {
    setup();
    move(grip);
    expect(tooltip.hidden).toBeFalse();
    grip.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    expect(tooltip.hidden).toBeTrue();
    move(canvas, 'mouse', 1);
    expect(tooltip.hidden).toBeTrue();
    move(canvas, 'touch');
    expect(tooltip.hidden).toBeTrue();
    move(canvas);
    expect(tooltip.hidden).toBeFalse();
    mount.dispatchEvent(new PointerEvent('pointerleave'));
    expect(tooltip.hidden).toBeTrue();
    move(grip);
    stop?.();
    stop = undefined;
    move(grip);
    expect(tooltip.hidden).toBeTrue();
  });

  it('does not show a tooltip with a coarse pointer', () => {
    setup(true, false);
    move(grip);
    expect(tooltip.hidden).toBeTrue();
  });

  it('does not enable hover for a decorative globe', () => {
    setup(false);
    move(canvas);
    expect(tooltip.hidden).toBeTrue();
  });
});
