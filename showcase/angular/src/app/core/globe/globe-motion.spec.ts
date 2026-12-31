import { AUTO_SPIN, GlobeMotion } from './globe-motion';

describe('Active now globe motion', () => {
  let canvas: HTMLCanvasElement;
  let motion: GlobeMotion;

  beforeEach(() => {
    canvas = document.createElement('canvas');
    document.body.append(canvas);
    spyOn(canvas, 'getBoundingClientRect').and.returnValue(new DOMRect());
    spyOn(canvas, 'setPointerCapture');
    motion = new GlobeMotion(canvas, () => 100, () => undefined);
  });
  afterEach(() => {
    motion.destroy();
    canvas.remove();
  });

  function pointer(type: string, ms: number, clientX = 0, clientY = 0, buttons = 0, target: EventTarget = canvas): void {
    const event = new PointerEvent(type, { pointerId: 1, isPrimary: true, clientX, clientY, buttons });
    Object.defineProperty(event, 'timeStamp', { value: ms });
    target.dispatchEvent(event);
  }

  function key(type: 'keydown' | 'keyup', value: string): void {
    canvas.dispatchEvent(new KeyboardEvent(type, { key: value }));
  }

  function yaw(): number {
    const m = motion.matrix();
    return Math.atan2(-m.m31, m.m11);
  }

  function travel(seconds: number, fps = 60): number {
    let total = 0;
    let previous = yaw();
    for (let i = 0; i < Math.round(seconds * fps); i++) {
      motion.advance(1 / fps);
      const next = yaw();
      total += Math.atan2(Math.sin(next - previous), Math.cos(next - previous));
      previous = next;
    }
    return total;
  }

  function swipe(x: number[], up = x.length * 15): void {
    pointer('pointerdown', 0, x[0]);
    x.slice(1).forEach((value, i) => pointer('pointermove', (i + 1) * 15, value));
    pointer('pointerup', up, x[x.length - 1]);
  }

  for (const degrees of [165, 179, 181, 345]) {
    it(`resumes forward from a stationary hold at ${degrees}° without unwinding`, () => {
      motion.advance(degrees * Math.PI / 180 / AUTO_SPIN);
      pointer('pointerdown', 0);
      expect(travel(1)).toBeCloseTo(0, 8);
      pointer('pointerup', 1000);
      expect(travel(0.85)).toBeCloseTo(0, 8);
      const first = travel(0.75);
      expect(first).toBeCloseTo(AUTO_SPIN * 0.75 / Math.E, 7);
      expect(travel(0.75)).toBeGreaterThan(first);
      travel(10);
      expect(travel(1)).toBeCloseTo(AUTO_SPIN, 6);
    });
  }

  it('follows the grabbed longitude at the centre and rim, even above the equator', () => {
    pointer('pointerdown', 0, 0, 60);
    pointer('pointermove', 15, 40, 60);
    expect(yaw()).toBeCloseTo(Math.asin(0.5), 7);
    pointer('pointermove', 30, 76, 60);
    expect(yaw()).toBeCloseTo(Math.asin(0.95), 7);
    pointer('pointermove', 45, 76, -100);
    expect(yaw()).toBeCloseTo(Math.asin(0.95), 7);
  });

  it('rights only the bounded swing without vertical momentum or a longitude correction', () => {
    pointer('pointerdown', 0);
    pointer('pointermove', 15, 40, -30);
    expect(motion.matrix().m23).toBeLessThan(0);
    expect(motion.matrix().m23).toBeCloseTo(-0.14, 2);
    pointer('pointermove', 120, 40, -400);
    const pole = motion.matrix().m22;
    expect(pole).toBeGreaterThanOrEqual(Math.cos(Math.PI / 9));
    expect(pole).toBeLessThan(0.95);
    expect(travel(1)).toBeCloseTo(0, 7);
    expect(motion.matrix().m22).toBe(pole);
    pointer('pointerup', 1120, 40, -400);
    expect(travel(0.85)).toBeCloseTo(0, 7);
    expect(motion.matrix().m22).toBe(pole);
    const tilt = Math.acos(pole);
    const duration = 1.25 + 1.35 * Math.sqrt(tilt / Math.PI);
    for (let step = 1; step <= 20; step++) {
      motion.advance(duration / 20);
      const expected = -tilt * (1 + Math.cos(Math.PI * step / 20)) / 2;
      expect(Math.asin(motion.matrix().m23)).toBeCloseTo(expected, 7);
    }
    expect(yaw()).toBeGreaterThan(Math.asin(0.4));
    travel(1);
    expect(motion.matrix().m22).toBe(1);
  });

  it('keeps a flick tilted throughout its coast and another quarter second, even across a dropped frame', () => {
    pointer('pointerdown', 0, -45);
    pointer('pointermove', 15, -15, 20);
    pointer('pointermove', 30, 15, 40);
    pointer('pointerup', 32, 15, 40);
    const tilt = Math.asin(motion.matrix().m23);
    const coast = Math.log(10.24 / (AUTO_SPIN + 0.24)) / 1.25;
    motion.advance(coast + 0.24);
    expect(Math.asin(motion.matrix().m23)).toBeCloseTo(tilt, 8);
    const duration = 1.25 + 1.35 * Math.sqrt(tilt / Math.PI);
    motion.advance(0.01 + duration / 2);
    expect(Math.asin(motion.matrix().m23)).toBeCloseTo(tilt / 2, 8);
    motion.advance(duration / 2);
    expect(motion.matrix().m22).toBeCloseTo(1, 8);
    expect(travel(1)).toBeCloseTo(AUTO_SPIN, 7);
  });

  it('ignores a last one-pixel reversal and caps the fitted speed before integrating friction', () => {
    swipe([-40, -15, 10, 35, 34], 62);
    const expected = 10.24 * (1 - Math.exp(-1.25 * 0.5)) / 1.25 - 0.24 * 0.5;
    expect(travel(0.5)).toBeCloseTo(expected, 6);
    for (let i = 0; i < 35; i++) expect(travel(0.1)).toBeGreaterThanOrEqual(0.018 - 1e-8);
    expect(travel(1)).toBeCloseTo(AUTO_SPIN, 7);
  });

  it('travels the same distance through the handoff with dropped frames', () => {
    swipe([-40, -15, 10, 35]);
    const smooth = travel(4, 120);
    swipe([-40, -15, 10, 35]);
    expect(travel(4, 8)).toBeCloseTo(smooth, 7);
  });

  it('keeps a sustained reversal, brakes it to rest and returns to the ordinary spin', () => {
    swipe([0, 45, 35, 15, -10, -30], 78);
    const early = travel(0.2);
    const later = travel(0.2);
    expect(early).toBeLessThan(later);
    expect(later).toBeLessThan(0);
    travel(9);
    expect(travel(1)).toBeCloseTo(AUTO_SPIN, 4);
  });

  it('does not fling after stillness, a short slip, or fewer than three recent samples', () => {
    swipe([0, 12, 30], 126);
    expect(travel(0.5)).toBeCloseTo(0, 8);
    swipe([0, 2, 5]);
    expect(travel(0.5)).toBeCloseTo(0, 8);
    swipe([0, 42]);
    expect(travel(0.5)).toBeCloseTo(0, 8);
    pointer('pointerdown', 0);
    pointer('pointermove', 110, 30);
    pointer('pointermove', 120, 50);
    pointer('pointerup', 121);
    expect(travel(0.5)).toBeCloseTo(0, 8);
  });

  it('carries a flick released beyond the rim at the speed of the pointer', () => {
    for (const side of [1, -1]) {
      motion.destroy();
      motion = new GlobeMotion(canvas, () => 100, () => undefined);
      swipe(Array.from({ length: 21 }, (_, i) => side * i * 9), 305);
      expect(yaw()).toBeCloseTo(side * Math.PI / 2, 7);
      const expected = 6.24 * (1 - Math.exp(-1.25 * 0.5)) / 1.25 - 0.24 * 0.5;
      expect(travel(0.5)).toBeCloseTo(side * expected, 6);
    }
  });

  it('does not replay a flick after the pointer rests or drifts beyond the rim', () => {
    const outward = Array.from({ length: 11 }, (_, i) => i * 18);
    swipe(outward, 246);
    expect(travel(0.5)).toBeCloseTo(0, 8);
    swipe([...outward, ...Array.from({ length: 10 }, (_, i) => 181 + i)], 305);
    expect(travel(0.5)).toBeCloseTo(0, 8);
  });

  for (const release of ['pointerup', 'lostpointercapture']) {
    it(`fits the last 85 ms of motion on ${release}, including a delayed release`, () => {
      pointer('pointerdown', 0);
      pointer('pointermove', 40, 3);
      pointer('pointermove', 85, 6);
      pointer(release, 180, 6);
      expect(travel(0.2)).toBeGreaterThan(0.1);
      pointer('pointerdown', 300);
      pointer('pointermove', 340, 3);
      pointer('pointermove', 386, 6);
      pointer(release, 387, 6);
      expect(travel(0.2)).toBeCloseTo(0, 8);
    });
  }

  it('coasts once when capture loss with no buttons precedes pointerup on a short flick', () => {
    swipe([0, 10, 20], 40);
    const ordinary = travel(1);
    expect(ordinary).toBeGreaterThan(1);
    pointer('pointerdown', 1100);
    pointer('pointermove', 1115, 10);
    pointer('pointermove', 1130, 20);
    pointer('lostpointercapture', 1140, 20);
    expect(motion.isDragging()).toBeFalse();
    expect(motion.isCoastingFast()).toBeTrue();
    pointer('pointerup', 1240, 20, 0, 0, document.body);
    expect(travel(1)).toBeCloseTo(ordinary, 7);
  });

  it('tracks only the active pointer off the canvas after losing capture while pressed', () => {
    pointer('pointerdown', 0);
    pointer('lostpointercapture', 5, 0, 0, 1);
    expect(motion.isDragging()).toBeTrue();
    window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 2, clientX: 50 }));
    window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 2 }));
    expect(yaw()).toBeCloseTo(0, 8);
    pointer('pointermove', 15, -10, 0, 1, document.body);
    pointer('pointermove', 30, -20, 0, 1, window);
    expect(yaw()).toBeCloseTo(Math.asin(-0.2), 7);
    pointer('pointerup', 35, -20, 0, 0, window);
    expect(motion.isDragging()).toBeFalse();
    expect(travel(0.2)).toBeLessThan(-0.5);
  });

  it('stops on a real cancel or a still release after losing capture', () => {
    for (const release of ['pointercancel', 'lostpointercapture']) {
      pointer('pointerdown', 0);
      pointer('pointermove', 15, 12);
      pointer('pointermove', 30, 25);
      if (release === 'pointercancel') {
        pointer('lostpointercapture', 32, 25, 0, 1);
        pointer('pointercancel', 35, 25, 0, 0, window);
      } else {
        pointer('lostpointercapture', 530, 25);
      }
      expect(travel(0.5)).toBeCloseTo(0, 8);
    }
  });

  it('freezes tilt and longitude for the entire hover, then waits before easing forward', () => {
    pointer('pointerdown', 0);
    pointer('pointermove', 10, 20, 40);
    pointer('pointerup', 200);
    travel(1.25);
    const tilt = motion.matrix().m23;
    motion.setHoverPaused(true);
    expect(travel(5)).toBe(0);
    expect(motion.matrix().m23).toBe(tilt);
    motion.setHoverPaused(false);
    expect(travel(0.35)).toBeCloseTo(0, 8);
    expect(motion.matrix().m23).toBeCloseTo(tilt, 8);
    expect(travel(0.75)).toBeCloseTo(AUTO_SPIN * 0.75 / Math.E, 7);
    expect(motion.matrix().m23).toBeLessThan(tilt);
  });

  it('catches immediately and discards old momentum on a still release', () => {
    swipe([0, 12, 25]);
    expect(travel(0.2)).toBeGreaterThan(0.5);
    pointer('pointerdown', 300);
    expect(travel(1)).toBeCloseTo(0, 8);
    pointer('lostpointercapture', 1300);
    expect(travel(0.85)).toBeCloseTo(0, 8);
    expect(travel(0.75)).toBeCloseTo(AUTO_SPIN * 0.75 / Math.E, 7);
  });

  it('does not grab outside the sphere or turn a second touch into a fling', () => {
    pointer('pointerdown', 0, 90, 80);
    expect(canvas.setPointerCapture).not.toHaveBeenCalled();
    expect(travel(1)).toBeCloseTo(AUTO_SPIN, 7);
    pointer('pointerdown', 0, 107);
    expect(canvas.setPointerCapture).toHaveBeenCalledWith(1);
    pointer('pointermove', 15, 60);
    pointer('pointermove', 30, 20);
    const stopped = yaw();
    window.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 2, pointerType: 'touch' }));
    pointer('pointermove', 40, -20);
    pointer('pointerup', 45, -20);
    travel(0.5);
    expect(yaw()).toBeCloseTo(stopped, 7);
  });

  it('accelerates held arrows without repeat jumps and keeps the other axis on keyup', () => {
    key('keydown', 'ArrowRight');
    expect(yaw()).toBeCloseTo(0, 8);
    const early = travel(0.15);
    key('keydown', 'ArrowRight');
    expect(travel(0.15)).toBeGreaterThan(early);
    key('keydown', 'ArrowUp');
    travel(0.2);
    key('keyup', 'ArrowUp');
    const initialSpeed = 1.2 * (1 - Math.exp(-0.5 / 0.15));
    expect(travel(1)).toBeCloseTo(1.2 - (1.2 - initialSpeed) * 0.15 * (1 - Math.exp(-1 / 0.15)), 6);
    key('keyup', 'ArrowRight');
    expect(travel(0.85)).toBeCloseTo(0, 8);
    expect(travel(0.75)).toBeCloseTo(AUTO_SPIN * 0.75 / Math.E, 7);
    key('keydown', ' ');
    expect(travel(1)).toBeCloseTo(0, 8);
    key('keyup', ' ');
    expect(travel(0.85)).toBeCloseTo(0, 8);
    expect(travel(0.75)).toBeCloseTo(AUTO_SPIN * 0.75 / Math.E, 7);
  });

  it('registers an arrow tap even when keyup arrives before the next animation frame', () => {
    key('keydown', 'ArrowLeft');
    key('keyup', 'ArrowLeft');
    expect(yaw()).toBeLessThan(0);
    expect(travel(0.85)).toBeCloseTo(0, 8);
  });

  it('redraws only manual movements under reduced motion', () => {
    motion.destroy();
    const redraw = jasmine.createSpy('redraw');
    motion = new GlobeMotion(canvas, () => 100, redraw, false);
    swipe([0, 20, 40]);
    const dragged = yaw();
    expect(dragged).toBeCloseTo(Math.asin(0.4), 7);
    key('keydown', 'ArrowLeft');
    key('keyup', 'ArrowLeft');
    expect(yaw()).toBeLessThan(dragged);
    expect(travel(3)).toBeCloseTo(0, 8);
    expect(redraw).toHaveBeenCalledTimes(3);
  });
});
