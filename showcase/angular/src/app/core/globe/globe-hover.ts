import { GlobeMotion } from './globe-motion';
import { GlobeRegion, ProjectedPoint } from './globe-visualization.types';

type Point = { x: number; y: number };
type Probe = { region: GlobeRegion; base: ProjectedPoint; tip: Point };

export function closestRegion(point: Point, probes: readonly Probe[], displayed?: GlobeRegion): GlobeRegion | undefined {
  let nearest = Infinity;
  let depth = Infinity;
  let selected: GlobeRegion | undefined;
  for (const { region, base, tip } of probes) {
    if (base.z > 0 || !region.tooltip) continue;
    const dx = tip.x - base.x;
    const dy = tip.y - base.y;
    const x = point.x - base.x;
    const y = point.y - base.y;
    const lengthSquared = dx * dx + dy * dy;
    const t = lengthSquared ? Math.max(0, Math.min(1, (x * dx + y * dy) / lengthSquared)) : 0;
    const distance = (x - t * dx) ** 2 + (y - t * dy) ** 2;
    // Allow small pointer corrections without repeatedly dismissing the current label.
    if (distance > (region === displayed ? 30 : 22) ** 2) continue;
    if (distance < nearest || (distance === nearest && base.z < depth)) {
      nearest = distance;
      depth = base.z;
      selected = region;
    }
  }
  return selected;
}

export class GlobeHover {
  private readonly listeners = new AbortController();
  private point?: Point;
  private displayed?: GlobeRegion;
  private positionedAt?: Point;

  constructor(
    canvas: HTMLCanvasElement,
    private readonly tooltip: HTMLElement,
    private readonly motion: GlobeMotion,
    redraw: () => void
  ) {
    const options = { signal: this.listeners.signal };
    const fine = window.matchMedia('(any-pointer: fine)');
    // The circular grip covers the canvas centre, but probe tips can reach beyond it.
    const mount = canvas.parentElement ?? canvas;
    const clear = () => {
      if (!this.point) return;
      this.point = undefined;
      this.hide();
      redraw();
    };
    mount.addEventListener('pointermove', event => {
      if (!fine.matches || event.pointerType === 'touch' || event.buttons || motion.isDragging()) return clear();
      const rect = canvas.getBoundingClientRect();
      this.point = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      redraw();
    }, options);
    mount.addEventListener('pointerdown', clear, options);
    canvas.addEventListener('keydown', clear, options);
    mount.addEventListener('pointerleave', clear, options);
    mount.addEventListener('pointercancel', clear, options);
    window.addEventListener('blur', clear, options);
    window.addEventListener('resize', clear, options);
    window.addEventListener('scroll', clear, { ...options, capture: true });
    fine.addEventListener('change', clear, options);
  }

  update(probes: readonly Probe[], width: number, height: number): GlobeRegion | undefined {
    if (!this.point) return;
    // Rotation can bring another region under a stationary pointer between events.
    const region = this.motion.isDragging() || this.motion.isCoastingFast()
      ? undefined : closestRegion(this.point, probes, this.displayed);
    if (!region?.tooltip) {
      if (this.displayed) this.hide();
      return;
    }
    if (region === this.displayed && this.positionedAt === this.point) return region;
    if (region !== this.displayed) {
      this.tooltip.querySelector('bdi')!.textContent = region.tooltip.place;
      this.tooltip.querySelector('span')!.textContent = region.tooltip.users;
      this.motion.setHoverPaused(true);
      this.tooltip.hidden = false;
      this.displayed = region;
    }
    this.positionedAt = this.point;
    const { x, y } = this.point;
    const w = this.tooltip.offsetWidth;
    const h = this.tooltip.offsetHeight;
    const left = x + 18 + w <= width ? x + 18 : x - w - 18;
    this.tooltip.style.left = `${Math.max(0, left)}px`;
    this.tooltip.style.top = `${Math.max(0, Math.min(height - h, y - h / 2))}px`;
    return region;
  }

  private hide(): void {
    this.displayed = undefined;
    this.tooltip.hidden = true;
    this.motion.setHoverPaused(false);
  }

  destroy(): void {
    this.listeners.abort();
    this.hide();
  }
}
