import { TestBed } from '@angular/core/testing';
import { closestRegion, GlobeHover } from './globe-hover';
import { GlobeMotion } from './globe-motion';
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

  it('gives only the displayed group an eight-pixel margin before leaving', () => {
    const probes = [{ region: city, base: { x: 0, y: 0, z: -1 }, tip: { x: 0, y: 0 } }];
    expect(closestRegion({ x: 23, y: 0 }, probes, other)).toBeUndefined();
    expect(closestRegion({ x: 30, y: 0 }, probes, city)).toBe(city);
    expect(closestRegion({ x: 31, y: 0 }, probes, city)).toBeUndefined();
  });

  it('ignores back-facing pins and resolves overlaps by distance, then depth', () => {
    const cursor = { x: 0, y: 0 };
    const pin = (region: GlobeRegion, x: number, z: number) => ({ region, base: { x, y: 0, z }, tip: { x, y: 0 } });
    expect(closestRegion(cursor, [pin(city, 0, 0.01)])).toBeUndefined();
    expect(closestRegion(cursor, [pin(city, 1, -0.1), pin(other, 2, -0.9)])).toBe(city);
    expect(closestRegion(cursor, [pin(city, 1, -0.1), pin(other, 1, -0.9)])).toBe(other);
  });
});

describe('Globe tooltip', () => {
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

  function mockPointer(fine: boolean): void {
    const media = window.matchMedia('(any-pointer: fine)');
    spyOnProperty(media, 'matches').and.returnValue(fine);
    spyOn(window, 'matchMedia').and.returnValue(media);
  }

  function setup(interactive = true, fine = true): void {
    mockPointer(fine);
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

  it('keeps every pin as it was when a static globe redraws later under a moving pointer', () => {
    const ctx = canvas.getContext('2d')!;
    const clock = spyOn(performance, 'now').and.returnValue(1000);
    let drawn: string[] = [];
    spyOn(ctx, 'arc').and.callFake((x, y, radius) => { drawn.push([x, y, radius, ctx.fillStyle].join()); });
    setup();
    const first = drawn;
    drawn = [];
    clock.and.returnValue(3000);
    // No pin is near the corner, so nothing is highlighted either.
    grip.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: 5, clientY: 5, pointerType: 'mouse' }));
    expect(tooltip.hidden).toBeTrue();
    expect(drawn.length).toBeGreaterThan(0);
    expect(drawn).toEqual(first);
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

  it('keeps a parked pointer from stopping a fast flick, then pauses while the label shows', () => {
    mockPointer(true);
    spyOn(canvas, 'setPointerCapture');
    const motion = new GlobeMotion(canvas, () => 150, () => undefined, true, grip);
    const hover = new GlobeHover(canvas, tooltip, motion, () => undefined);
    const pin = { region: city, base: { x: 200, y: 200, z: -1 }, tip: { x: 200, y: 200 } };
    const drag = (target: EventTarget, type: string, x: number, ms: number) => {
      const event = new PointerEvent(type, { clientX: x, clientY: 200, isPrimary: true, pointerId: 1 });
      Object.defineProperty(event, 'timeStamp', { value: ms });
      target.dispatchEvent(event);
    };
    try {
      drag(grip, 'pointerdown', 170, 0);
      move(grip);
      expect(hover.update([pin], 400, 400)).toBeUndefined();
      drag(window, 'pointermove', 185, 15);
      drag(window, 'pointermove', 200, 30);
      drag(canvas, 'lostpointercapture', 200, 35);
      move(grip);
      expect(hover.update([pin], 400, 400)).toBeUndefined();
      expect(tooltip.hidden).toBeTrue();
      const start = motion.matrix().m31;
      motion.advance(0.2);
      expect(motion.matrix().m31).not.toBe(start);
      motion.advance(3);
      expect(hover.update([pin], 400, 400)).toBe(city);
      expect(tooltip.hidden).toBeFalse();
      const paused = motion.matrix().m31;
      motion.advance(1);
      expect(motion.matrix().m31).toBe(paused);
      mount.dispatchEvent(new PointerEvent('pointerleave'));
      motion.advance(0.35);
      expect(motion.matrix().m31).toBe(paused);
      motion.advance(0.5);
      expect(motion.matrix().m31).not.toBe(paused);
    } finally {
      hover.destroy();
      motion.destroy();
    }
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
