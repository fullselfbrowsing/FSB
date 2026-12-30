export const AUTO_SPIN = 0.18; // radians per second
const DRAG = 2.5; // exponential decay rate per second
const SPIN_UP = 0.4; // seconds

// Unit quaternion. Unlike longitude/latitude offsets, screen-space turns still
// follow the pointer after a vertical flick carries a pole past the viewer.
type Orientation = [x: number, y: number, z: number, w: number];

export class GlobeMotion {
  private pose: Orientation = [0, 0, 0, 1];
  private pointer: PointerEvent | null = null;
  private key = '';
  private vx = 0;
  private vy = 0;
  private returning: Orientation | null = null;
  private elapsed = SPIN_UP;
  private readonly listeners = new AbortController();

  constructor(private readonly canvas: HTMLCanvasElement, radius: () => number, redraw: () => void) {
    const options = { signal: this.listeners.signal };
    canvas.addEventListener('pointerdown', event => {
      if (this.pointer || !event.isPrimary || event.button !== 0) return;
      canvas.setPointerCapture(event.pointerId);
      this.key = '';
      this.pointer = event;
      this.vx = this.vy = 0;
    }, options);
    canvas.addEventListener('pointermove', event => {
      const last = this.pointer;
      if (!last || last.pointerId !== event.pointerId) return;
      const r = radius();
      if (!r) return;
      const dx = (event.clientX - last.clientX) / r;
      const dy = (event.clientY - last.clientY) / r;
      if (!dx && !dy) return;
      this.turn(dx, dy);
      // A pause before the last move is not part of the flick. Cap the
      // speed, not its components, so a fast diagonal keeps its direction.
      const ms = Math.max(8, Math.min(event.timeStamp - last.timeStamp, 50));
      const rate = Math.min(1000 / ms, 8 / Math.hypot(dx, dy));
      this.vx = dx * rate;
      this.vy = dy * rate;
      this.pointer = event;
      redraw();
    }, options);
    const release = (event: PointerEvent): void => {
      if (event.pointerId !== this.pointer?.pointerId) return;
      if (event.type !== 'pointerup' || event.timeStamp - this.pointer.timeStamp > 100) {
        this.vx = this.vy = 0;
      }
      this.pointer = null;
      this.startReturn();
    };
    canvas.addEventListener('pointerup', release, options);
    canvas.addEventListener('pointercancel', release, options);
    canvas.addEventListener('lostpointercapture', release, options);

    canvas.addEventListener('keydown', event => {
      if (this.pointer || event.altKey || event.ctrlKey || event.metaKey) return;
      switch (event.key) {
        case 'ArrowLeft': this.turn(-0.15, 0); break;
        case 'ArrowRight': this.turn(0.15, 0); break;
        case 'ArrowUp': this.turn(0, -0.15); break;
        case 'ArrowDown': this.turn(0, 0.15); break;
        case ' ': break;
        default: return;
      }
      event.preventDefault();
      this.key = event.key;
      this.vx = this.vy = 0;
      redraw();
    }, options);
    const releaseKey = (): void => {
      if (!this.key) return;
      this.key = '';
      this.startReturn();
    };
    canvas.addEventListener('keyup', event => {
      if (event.key === this.key) releaseKey();
    }, options);
    canvas.addEventListener('blur', releaseKey, options);
  }

  destroy(): void {
    this.listeners.abort();
    if (this.pointer && this.canvas.hasPointerCapture(this.pointer.pointerId)) {
      this.canvas.releasePointerCapture(this.pointer.pointerId);
    }
  }

  private turn(dx: number, dy: number): void {
    const angle = Math.hypot(dx, dy);
    if (!angle) return;
    // The visible hemisphere has negative z, so a right drag turns about -y.
    const scale = Math.sin(angle / 2) / angle;
    const a = dy * scale, b = -dx * scale, c = Math.cos(angle / 2);
    const [x, y, z, w] = this.pose;
    this.pose = [
      c * x + a * w + b * z, c * y + b * w - a * z,
      c * z + a * y - b * x, c * w - a * x - b * y,
    ];
  }

  private startReturn(): void {
    this.returning = this.pose;
    this.elapsed = 0;
  }

  advance(dt: number): void {
    if (this.pointer || this.key) return;
    if (Math.hypot(this.vx, this.vy) > 0.04) {
      const decay = Math.exp(-DRAG * dt);
      const travel = (1 - decay) / DRAG;
      this.turn(this.vx * travel, this.vy * travel);
      this.vx *= decay;
      this.vy *= decay;
      this.startReturn();
    } else if (this.returning) {
      this.elapsed += dt;
      const t = Math.min(1, this.elapsed / 1.6);
      const ease = t * t * (3 - 2 * t);
      const [x, y, z, w] = this.returning;
      // q and -q describe the same pose. Take the shorter arc home.
      const k = (w < 0 ? -1 : 1) * (1 - ease);
      const length = Math.hypot(k * x, k * y, k * z, k * w + ease);
      this.pose = [k * x / length, k * y / length, k * z / length, (k * w + ease) / length];
      if (t === 1) {
        this.returning = null;
        this.elapsed = 0;
      }
    } else {
      this.elapsed = Math.min(this.elapsed + dt, SPIN_UP);
      this.turn(AUTO_SPIN * dt * this.elapsed / SPIN_UP, 0);
    }
  }

  matrix(): DOMMatrix {
    const [x, y, z, w] = this.pose;
    const angle = 2 * Math.atan2(Math.hypot(x, y, z), w);
    return new DOMMatrix().rotateAxisAngleSelf(x, y, z, angle * 180 / Math.PI);
  }
}
