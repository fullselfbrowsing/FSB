import { GlobeMotion } from './globe-motion';

describe('Active now globe motion', () => {
  let canvas: HTMLCanvasElement;
  let motion: GlobeMotion;

  beforeEach(() => {
    canvas = document.createElement('canvas');
    spyOn(canvas, 'setPointerCapture');
    motion = new GlobeMotion(canvas, () => 100, () => undefined);
  });
  afterEach(() => motion.destroy());

  function pointer(type: string, ms: number, clientX = 0, clientY = 0): void {
    const event = new PointerEvent(type, { pointerId: 1, isPrimary: true, clientX, clientY });
    Object.defineProperty(event, 'timeStamp', { value: ms });
    canvas.dispatchEvent(event);
  }

  function front(frames = 0): DOMPoint {
    for (let i = 0; i < frames; i++) motion.advance(1 / 60);
    return motion.matrix().transformPoint({ z: -1 });
  }

  it('follows a diagonal drag, holds, then eases home without replaying old velocity', () => {
    pointer('pointerdown', 0);
    pointer('pointermove', 40, 40, -30);
    const dragged = front();
    expect(dragged.x).toBeGreaterThan(0);
    expect(dragged.y).toBeLessThan(0);
    expect(front(60).x).toBeCloseTo(dragged.x, 6);
    pointer('pointerup', 1040, 40, -30);
    const easing = front(12);
    expect(easing.x).toBeLessThan(dragged.x);
    expect(easing.x).toBeGreaterThan(dragged.x * 0.9);
    const home = front(84);
    expect(home.z).toBeCloseTo(-1, 5);
    expect(front(60).x).toBeGreaterThan(0);
  });

  it('coasts in the final direction, slows down and resumes the original spin', () => {
    pointer('pointerdown', 0);
    pointer('pointermove', 20, 6);
    pointer('pointermove', 60, -6);
    pointer('pointerup', 62, -6);
    const yaw = (frames: number) => Math.asin(front(frames).x);
    const release = yaw(0);
    const early = yaw(6);
    const later = yaw(6);
    expect(early).toBeLessThan(release);
    expect(later).toBeLessThan(early);
    expect(early - later).toBeLessThan(release - early);
    const resumed = yaw(240);
    expect(yaw(60) - resumed).toBeCloseTo(0.18, 5);
  });

  it('can catch a flick and recovers after capture is lost', () => {
    pointer('pointerdown', 0);
    pointer('pointermove', 30, 0, 15);
    pointer('pointerup', 35, 0, 15);
    const moving = front(6);
    expect(moving.y).toBeGreaterThan(0.15);
    pointer('pointerdown', 135);
    expect(front(60).y).toBeCloseTo(moving.y, 6);
    pointer('lostpointercapture', 1135);
    expect(front(150).y).toBeCloseTo(0, 6);
    expect(front().x).toBeGreaterThan(0);
  });
});
