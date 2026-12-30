export const AUTO_SPIN = 0.18; // radians per second
const DRAG = 1.25; // per second
const FRICTION = 0.3; // radians per second squared
const MAX_PITCH = Math.PI / 9;
const KEY_SPEED = 1.2;
const DWELL = 0.6; // seconds
const SPIN_UP = 0.4;
const WINDOW_MS = 70;
export const GRIP = 1.08;

type Sample = { ms: number; x: number; yaw: number };

function releaseSpeed(samples: Sample[], ms: number): number {
  const last = samples.at(-1);
  if (!last || ms - last.ms > 50) return 0;
  const recent = samples.filter(s => ms - s.ms <= WINDOW_MS);
  const previous = recent.at(-2);
  if (previous && Math.abs(last.x - previous.x) < 3 && Math.abs(previous.x - recent[0].x) >= 12) {
    recent.pop();
  }
  if (recent.length < 3 || Math.abs(recent[recent.length - 1].x - recent[0].x) < 6) return 0;

  // Regress the actual turn, not screen pixels: a pixel near the rim travels a larger arc.
  const mean = recent.reduce((sum, s) => sum + s.ms, 0) / recent.length;
  let covariance = 0, variance = 0;
  for (const sample of recent) {
    const dt = sample.ms - mean;
    covariance += dt * (sample.yaw - recent[0].yaw);
    variance += dt * dt;
  }
  return variance ? Math.max(-10, Math.min(10, 1000 * covariance / variance)) : 0;
}

function longitude(x: number, y: number, radius: number): number {
  const rho = Math.sqrt(Math.max(radius * radius - y * y, (0.3 * radius) ** 2));
  return Math.asin(Math.max(-1, Math.min(1, x / rho)));
}

export class GlobeMotion {
  // Store swing about screen X and twist about the globe's -Y axis separately.
  // Keeping yaw unwrapped makes both the fit and the return continuous across ±π.
  private yaw = 0;
  private pitch = 0;
  private speed = AUTO_SPIN;
  private pitchSpeed = 0;
  private releasePitch = 0;
  private elapsed = 0;
  private restarting = false;
  private pointer: PointerEvent | null = null;
  private readonly samples: Sample[] = [];
  private readonly keys = new Set<string>();
  private readonly listeners = new AbortController();

  constructor(
    private readonly canvas: HTMLCanvasElement,
    radius: () => number,
    redraw: () => void,
    private readonly animate = true,
    grip: HTMLElement = canvas
  ) {
    const options = { signal: this.listeners.signal };
    const active = new Set<number>();
    // A second finger may land outside the grip. Stop before pinch zoom changes client coordinates.
    window.addEventListener('pointerdown', event => {
      active.add(event.pointerId);
      if (this.pointer && event.pointerId !== this.pointer.pointerId) this.cancelDrag();
    }, { ...options, capture: true });
    const forget = (event: PointerEvent) => active.delete(event.pointerId);
    window.addEventListener('pointerup', forget, { ...options, capture: true });
    window.addEventListener('pointercancel', forget, { ...options, capture: true });
    window.addEventListener('blur', () => {
      active.clear();
      this.cancelDrag();
    }, options);
    grip.addEventListener('pointerdown', event => {
      if (this.pointer || active.size > 1 || !event.isPrimary || event.button !== 0 || !radius()) return;
      const box = canvas.getBoundingClientRect();
      const x = event.clientX - box.left - box.width / 2;
      const y = event.clientY - box.top - box.height / 2;
      if (Math.hypot(x, y) > GRIP * radius()) return;
      event.preventDefault();
      canvas.focus({ preventScroll: true });
      canvas.setPointerCapture(event.pointerId);
      this.keys.clear();
      this.pointer = event;
      this.speed = this.pitchSpeed = 0;
      this.samples.length = 0;
      this.samples.push({ ms: event.timeStamp, x: event.clientX, yaw: this.yaw });
    }, options);
    canvas.addEventListener('pointermove', event => {
      let last = this.pointer;
      const r = radius();
      if (!last || last.pointerId !== event.pointerId || !r) return;
      const box = canvas.getBoundingClientRect();
      const cx = box.left + box.width / 2;
      const moves = event.getCoalescedEvents?.();
      // Browsers can deliver several hardware samples in one frame.
      for (const move of moves?.length ? moves : [event]) {
        const y = last.clientY - box.top - box.height / 2;
        const dx = longitude(move.clientX - cx, y, r) - longitude(last.clientX - cx, y, r);
        const dy = move.clientY - last.clientY;
        if (dx) {
          this.yaw += dx;
          this.samples.push({ ms: move.timeStamp, x: move.clientX, yaw: this.yaw });
          while (this.samples[0].ms < move.timeStamp - WINDOW_MS) this.samples.shift();
        }
        if (dy) this.nod(0.5 * dy / r);
        last = move;
      }
      this.pointer = event;
      redraw();
    }, options);
    const release = (event: PointerEvent): void => {
      if (event.pointerId !== this.pointer?.pointerId) return;
      this.pointer = null;
      this.resume(event.type === 'pointerup' ? releaseSpeed(this.samples, event.timeStamp) : 0);
    };
    canvas.addEventListener('pointerup', release, options);
    canvas.addEventListener('pointercancel', release, options);
    canvas.addEventListener('lostpointercapture', release, options);

    canvas.addEventListener('keydown', event => {
      if (this.pointer || event.altKey || event.ctrlKey || event.metaKey) return;
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' '].includes(event.key)) return;
      event.preventDefault();
      if (!this.keys.size || event.key === ' ') this.speed = this.pitchSpeed = 0;
      this.keys.add(event.key);
      if (!animate && !this.keys.has(' ')) {
        this.yaw += this.direction('ArrowRight', 'ArrowLeft') * 0.15;
        this.nod(this.direction('ArrowDown', 'ArrowUp') * 0.15);
        redraw();
      }
    }, options);
    canvas.addEventListener('keyup', event => {
      // A tap can finish entirely between paints. Give it one frame of input.
      if (this.keys.size === 1 && this.keys.has(event.key) && !this.speed && !this.pitchSpeed) {
        this.advance(1 / 60);
      }
      if (this.keys.delete(event.key) && !this.keys.size) this.resume(this.speed);
    }, options);
    canvas.addEventListener('blur', () => {
      if (this.keys.size) {
        this.keys.clear();
        this.resume(0);
      }
    }, options);
  }

  destroy(): void {
    this.listeners.abort();
    this.cancelDrag();
  }

  private cancelDrag(): void {
    if (!this.pointer) return;
    const id = this.pointer.pointerId;
    this.pointer = null;
    if (this.canvas.hasPointerCapture(id)) this.canvas.releasePointerCapture(id);
    this.resume(0);
  }

  private direction(positive: string, negative: string): number {
    return Number(this.keys.has(positive)) - Number(this.keys.has(negative));
  }

  private nod(angle: number): void {
    const fraction = Math.max(-0.999999, Math.min(0.999999, this.pitch / MAX_PITCH));
    this.pitch = MAX_PITCH * Math.tanh(Math.atanh(fraction) + angle / MAX_PITCH);
  }

  private resume(speed: number): void {
    this.speed = speed;
    this.pitchSpeed = 0;
    this.releasePitch = this.pitch;
    this.elapsed = 0;
    this.restarting = speed === 0;
  }

  advance(dt: number): void {
    if (!this.animate || this.pointer || this.keys.has(' ')) return;
    if (this.keys.size) {
      const yawTarget = KEY_SPEED * this.direction('ArrowRight', 'ArrowLeft');
      const pitchTarget = KEY_SPEED * this.direction('ArrowDown', 'ArrowUp');
      const blend = 1 - Math.exp(-dt / 0.15);
      this.yaw += yawTarget * dt + (this.speed - yawTarget) * 0.15 * blend;
      this.nod(pitchTarget * dt + (this.pitchSpeed - pitchTarget) * 0.15 * blend);
      this.speed += (yawTarget - this.speed) * blend;
      this.pitchSpeed += (pitchTarget - this.pitchSpeed) * blend;
      return;
    }
    this.elapsed += dt;
    if (this.releasePitch) {
      // For a fixed swing axis, slerp is linear in angle. Window the critically
      // damped response with smootherstep so it lands exactly upright at rest.
      const duration = 0.70 + 0.65 * Math.abs(this.releasePitch) / Math.PI;
      const t = Math.min(1, this.elapsed / duration);
      const ease = t ** 3 * (10 + t * (-15 + 6 * t));
      const spring = 8 * this.elapsed;
      this.pitch = this.releasePitch * (1 + spring) * Math.exp(-spring) * (1 - ease);
      if (t === 1) this.releasePitch = 0;
    }
    if (this.restarting) {
      // Integrate smoothstep across the frame, including either end of the ramp.
      const travel = (s: number) => {
        const t = Math.max(0, Math.min(1, (s - DWELL) / SPIN_UP));
        return AUTO_SPIN * (SPIN_UP * t ** 3 * (1 - 0.5 * t) + Math.max(0, s - DWELL - SPIN_UP));
      };
      this.yaw += travel(this.elapsed) - travel(this.elapsed - dt);
      if (this.elapsed >= DWELL + SPIN_UP) {
        this.speed = AUTO_SPIN;
        this.restarting = false;
      }
      return;
    }
    if (this.speed > AUTO_SPIN || this.speed < 0) {
      // Integrate viscous + bearing friction only up to the handoff (or zero
      // for a reverse spin), leaving the rest of this frame for the motor.
      const sign = Math.sign(this.speed);
      const offset = FRICTION / DRAG;
      const start = Math.abs(this.speed) + offset;
      const end = sign > 0 ? AUTO_SPIN : 0;
      const time = Math.log(start / (end + offset)) / DRAG;
      const coast = Math.min(dt, time);
      const loss = -start * Math.expm1(-DRAG * coast);
      this.yaw += sign * (loss / DRAG - offset * coast);
      this.speed = coast === time ? end : this.speed - sign * loss;
      dt -= coast;
    }
    const blend = 1 - Math.exp(-dt / 0.45);
    this.yaw += AUTO_SPIN * dt + (this.speed - AUTO_SPIN) * 0.45 * blend;
    this.speed += (AUTO_SPIN - this.speed) * blend;
  }

  matrix(): DOMMatrix {
    const degrees = 180 / Math.PI;
    return new DOMMatrix().rotateAxisAngleSelf(1, 0, 0, this.pitch * degrees)
      .rotateAxisAngleSelf(0, -1, 0, this.yaw * degrees);
  }
}
