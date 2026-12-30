// Rotating lat/long wireframe globe with pulsing per-region activity nodes.
// Extracted from SiteMapsPageComponent (which drew a hardcoded illustrative
// version of this) so the Stats page's "Active now" view can drive the same
// visualization from real region telemetry without duplicating the canvas/
// projection/animation code. The jitter PRNG may be passed in so
// a caller that draws its region counts first can preserve the original
// combined draw order (see SiteMapsPageComponent).
//
// Callers are responsible for the SSR guard (isPlatformBrowser) and for
// running setupGlobe() inside NgZone.runOutsideAngular -- this service does
// not touch PLATFORM_ID or NgZone itself.

import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';

import { GlobeHover } from './globe-hover';
import { AUTO_SPIN, GlobeMotion, GRIP } from './globe-motion';
import {
  GlobeRegion,
  LandGeoJson,
  LandPoint,
  ProbeNode,
  ProjectedPoint,
} from './globe-visualization.types';

/** Radius the interactive globe's strokes and dots were drawn for. */
const DRAWN_RADIUS = 181;

const NATURAL_EARTH_LAND_URL =
  'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_land.geojson';

/** Deterministic LCG PRNG. Exported so callers can draw stable region counts and hand the same stream to setupGlobe's `random` param, keeping counts + node jitter on one seeded sequence. */
export function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

@Injectable({ providedIn: 'root' })
export class GlobeVisualizationService {
  private readonly doc = inject(DOCUMENT);

  // Natural Earth coastline dots, fetched once per app session and shared by
  // every later setupGlobe() call -- the ~1MB GeoJSON would otherwise be
  // refetched on each globe rebuild.
  private cachedLandDots: LandPoint[] | null = null;

  /**
   * Wire the globe into `canvas`, scattering pulsing nodes around `regions`.
   * Starts a requestAnimationFrame loop and follows the size of the canvas. Pass
   * `animate = false` for a single-frame, reduced-motion rendering that still
   * redraws after resize, coastline load or a manual turn.
   *
   * `random` drives the per-node jitter. Callers that draw other values from
   * the same seeded stream first (region counts, see SiteMapsPageComponent)
   * can pass their PRNG in so the combined draw order stays stable.
   *
   * @returns Cleanup with an in-place region refresh that preserves the current gesture.
   */
  setupGlobe(
    canvas: HTMLCanvasElement,
    regions: readonly GlobeRegion[],
    random: () => number = createSeededRandom(719),
    animate = true,
    { interactive = false, grip, tooltip }: { interactive?: boolean; grip?: HTMLElement; tooltip?: HTMLElement } = {}
  ) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    let width = 0;
    let height = 0;
    let radius = 0;
    let scale = 1;
    let cx = 0;
    let cy = 0;
    let redrawStatic: (() => void) | null = null;

    const resize = (): void => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = rect.width;
      height = rect.height;
      cx = width / 2;
      cy = height / 2;
      radius = Math.min(width, height) * (interactive ? 0.365 : 0.42);
      // A bigger globe keeps the weight of its lines, dots and pins.
      scale = interactive ? Math.max(1, radius / DRAWN_RADIUS) : 1;
      if (grip) grip.style.width = `${2 * GRIP * radius}px`;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      redrawStatic?.();
    };

    resize();
    window.addEventListener('resize', resize);

    const parallels = 7;
    const meridians = 12;
    const segments = 60;
    const degreesToRadians = Math.PI / 180;
    const scatter = (data: readonly GlobeRegion[], rng: () => number): ProbeNode[] => {
      const rand = (min: number, max: number): number => min + rng() * (max - min);
      const nodes: ProbeNode[] = [];

      for (const region of data) {
        const count = Math.round(region.count);
        for (let i = 0; i < count; i += 1) {
          const lon = region.lon + rand(-region.spread, region.spread);
          const lat = region.lat + rand(-region.spread, region.spread) * 0.8;
          nodes.push({
            region,
            theta: lon * degreesToRadians,
            phi: (90 - lat) * degreesToRadians,
            len: interactive ? rand(0.14, 0.31) : rand(0.16, 0.4),
            phase: rand(0, Math.PI * 2),
            speed: rand(0.5, 1.4),
          });
        }
      }
      return nodes;
    };
    let nodes = scatter(regions, random);

    const motion = interactive ? new GlobeMotion(canvas, () => radius, () => redrawStatic?.(), animate, grip) : null;
    const hover = motion && tooltip ? new GlobeHover(canvas, tooltip, motion, () => redrawStatic?.()) : null;
    let matrix: ReturnType<GlobeMotion['matrix']> | undefined;
    const project = (theta: number, phi: number, rot: number): ProjectedPoint => {
      const angle = theta + rot;
      const x = -Math.sin(phi) * Math.cos(angle);
      const y = -Math.cos(phi);
      const z = -Math.sin(phi) * Math.sin(angle);
      if (!matrix) return { x: cx + x * radius, y: cy + y * radius, z };
      return {
        x: cx + (matrix.m11 * x + matrix.m21 * y + matrix.m31 * z) * radius,
        y: cy + (matrix.m12 * x + matrix.m22 * y + matrix.m32 * z) * radius,
        z: matrix.m13 * x + matrix.m23 * y + matrix.m33 * z,
      };
    };

    let landDots: readonly LandPoint[] = this.cachedLandDots ?? this.createRoughLandDots();
    const coastlineAbort = this.cachedLandDots
      ? null
      : this.loadNaturalEarthDots((dots) => {
          this.cachedLandDots = dots;
          landDots = dots;
          redrawStatic?.();
        });

    const accent = [255, 107, 53] as const;
    let rotation = 0;
    let previousTime = performance.now();
    let rafId: number | null = null;

    const draw = (now: number): void => {
      // The closed-form coast can span dropped frames. Bound long gaps after tab suspension.
      const dt = Math.max(0, Math.min((now - previousTime) / 1000, motion ? 0.25 : 0.05));
      previousTime = now;
      if (motion) {
        if (animate) motion.advance(dt);
        matrix = motion.matrix();
      } else if (animate) {
        rotation += dt * AUTO_SPIN;
      }
      ctx.clearRect(0, 0, width, height);

      const light = this.doc.documentElement.getAttribute('data-theme') === 'light';
      const lineBase = light ? '15,23,42' : '190,205,235';
      const lift = light ? 1 : 2.1;

      for (let m = 0; m < meridians; m += 1) {
        const theta = (m / meridians) * Math.PI * 2;
        ctx.beginPath();
        for (let s = 0; s <= segments; s += 1) {
          const phi = (s / segments) * Math.PI;
          const p = project(theta, phi, rotation);
          if (s === 0) {
            ctx.moveTo(p.x, p.y);
          } else {
            ctx.lineTo(p.x, p.y);
          }
        }
        ctx.strokeStyle = `rgba(${lineBase},${((light ? 0.08 : 0.09) * lift).toFixed(3)})`;
        ctx.lineWidth = 0.7 * scale;
        ctx.stroke();
      }

      for (let pa = 1; pa < parallels; pa += 1) {
        const phi = (pa / parallels) * Math.PI;
        ctx.beginPath();
        for (let s = 0; s <= segments; s += 1) {
          const theta = (s / segments) * Math.PI * 2;
          const p = project(theta, phi, rotation);
          if (s === 0) {
            ctx.moveTo(p.x, p.y);
          } else {
            ctx.lineTo(p.x, p.y);
          }
        }
        ctx.strokeStyle = `rgba(${lineBase},${((light ? 0.07 : 0.09) * lift).toFixed(3)})`;
        ctx.lineWidth = 0.7 * scale;
        ctx.stroke();
      }

      const landColor = light ? '51,65,85' : '150,170,205';
      this.drawLandDots(ctx, landDots, project, rotation, landColor, light, false, scale);
      this.drawLandDots(ctx, landDots, project, rotation, landColor, light, true, scale);

      // Under reduced motion the pointer can ask for a redraw, which must not move the pulse on.
      const tsec = animate ? now / 1000 : 0;
      const probes = nodes.map(node => {
        const base = project(node.theta, node.phi, rotation);
        const reach = 1 + node.len;
        const tip = {
          x: cx + (base.x - cx) * reach,
          y: cy + (base.y - cy) * reach,
        };
        return { node, region: node.region, base, tip };
      });
      const selected = hover?.update(probes, width, height);
      for (const { node, region, base, tip } of probes) {
        const pulse = (Math.sin(tsec * node.speed + node.phase) + 1) / 2;
        const front = (-base.z + 1) / 2;
        const active = selected === region;
        const emphasis = (opacity: number) => active ? Math.min(1, opacity + 0.36) : selected ? opacity * 0.72 : opacity;
        const alpha = emphasis((0.12 + front * 0.5) * (0.4 + pulse * 0.6));

        ctx.beginPath();
        ctx.moveTo(base.x, base.y);
        ctx.lineTo(tip.x, tip.y);
        ctx.strokeStyle = `rgba(${accent.join(',')},${(alpha * 0.7).toFixed(3)})`;
        ctx.lineWidth = (active ? 1.45 : 0.9) * scale;
        ctx.stroke();

        const dotRadius = (1.3 + pulse * 2.2) * (active ? 1.2 : 1) * scale;
        ctx.beginPath();
        ctx.arc(tip.x, tip.y, dotRadius, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${accent.join(',')},${alpha.toFixed(3)})`;
        ctx.fill();

        ctx.beginPath();
        ctx.arc(tip.x, tip.y, dotRadius * 3.2, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${accent.join(',')},${(alpha * 0.12).toFixed(3)})`;
        ctx.fill();

        ctx.beginPath();
        ctx.arc(base.x, base.y, 1.1 * scale, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${accent.join(',')},${emphasis(front * 0.4).toFixed(3)})`;
        ctx.fill();
      }

      if (animate) rafId = window.requestAnimationFrame(draw);
    };

    if (animate) {
      rafId = window.requestAnimationFrame(draw);
    } else {
      redrawStatic = () => draw(performance.now());
      redrawStatic();
    }

    // The box can change without the window, when figures or fonts arrive. Setting a canvas
    // size clears it, so draw at once rather than show an empty frame.
    const boxObserver = new ResizeObserver(() => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width === width && rect.height === height) return;
      resize();
      if (rafId === null) return;
      window.cancelAnimationFrame(rafId);
      draw(performance.now());
    });
    boxObserver.observe(canvas);

    const stop = () => {
      boxObserver.disconnect();
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      motion?.destroy();
      hover?.destroy();
      window.removeEventListener('resize', resize);
      redrawStatic = null;
      coastlineAbort?.abort();
    };
    stop.update = (data: readonly GlobeRegion[]) => {
      nodes = scatter(data, createSeededRandom(719));
      redrawStatic?.();
    };
    return stop;
  }

  private drawLandDots(
    ctx: CanvasRenderingContext2D,
    landDots: readonly LandPoint[],
    project: (theta: number, phi: number, rot: number) => ProjectedPoint,
    rotation: number,
    landColor: string,
    light: boolean,
    frontHemisphere: boolean,
    scale: number
  ): void {
    const dotRadius = 0.85 * scale;
    ctx.fillStyle = `rgba(${landColor},${frontHemisphere ? (light ? 0.34 : 0.42) : (light ? 0.13 : 0.16)})`;
    ctx.beginPath();
    for (const dot of landDots) {
      const p = project(dot.lon, dot.phi, rotation);
      // This projection treats negative z as the front face, matching the probe-node front factor.
      if (frontHemisphere ? p.z >= -0.02 : p.z < -0.02) continue;
      ctx.moveTo(p.x + dotRadius, p.y);
      ctx.arc(p.x, p.y, dotRadius, 0, Math.PI * 2);
    }
    ctx.fill();
  }

  private createRoughLandDots(): LandPoint[] {
    const landDots: LandPoint[] = [];
    for (let lat = -82; lat <= 82; lat += 4) {
      for (let lon = -180; lon < 180; lon += 4) {
        if (this.landAt(lon, lat)) {
          landDots.push({
            lon: lon * Math.PI / 180,
            phi: (90 - lat) * Math.PI / 180,
          });
        }
      }
    }
    return landDots;
  }

  private landAt(lon: number, lat: number): boolean {
    const inBox = (l0: number, l1: number, b0: number, b1: number): boolean =>
      lon >= l0 && lon <= l1 && lat >= b0 && lat <= b1;

    if (inBox(-125, -66, 30, 50)) return true;
    if (inBox(-140, -55, 50, 71) && lat < 70) return true;
    if (inBox(-118, -86, 15, 32)) return true;
    if (inBox(-92, -78, 8, 18)) return true;
    if (inBox(-168, -140, 55, 71)) return true;
    if (inBox(-52, -22, 60, 82)) return true;

    if (lon >= -81 && lon <= -34 && lat <= 12 && lat >= -55) {
      if (lat < -20) {
        return lon <= -40 - (lat + 20) * 0.6 && lon >= (lat < -30 ? -76 : -81);
      }
      return true;
    }

    if (inBox(-10, 40, 36, 60)) return true;
    if (inBox(5, 42, 60, 71)) return true;

    if (lon >= -17 && lon <= 51 && lat <= 37 && lat >= -35) {
      if (lat > 12) return lon <= 51;
      return lon <= 42 - Math.max(0, -lat) * 0.3;
    }

    if (inBox(40, 145, 8, 75) && lat < 75 && (lat > 55 || lon < 100 || lat > 20)) return true;
    if (inBox(60, 90, 8, 30)) return true;
    if (inBox(95, 140, -10, 28)) return true;
    if (inBox(100, 155, 25, 60)) return true;
    if (inBox(113, 153, -39, -11)) return true;

    return false;
  }

  private loadNaturalEarthDots(update: (dots: LandPoint[]) => void): AbortController {
    const abort = new AbortController();
    const pushPoint = (out: LandPoint[], lon: number, lat: number): void => {
      out.push({
        lon: lon * Math.PI / 180,
        phi: (90 - lat) * Math.PI / 180,
      });
    };
    const densifyRing = (ring: number[][], out: LandPoint[]): void => {
      for (let i = 0; i < ring.length - 1; i += 1) {
        const a = ring[i];
        const b = ring[i + 1];
        const dLon = b[0] - a[0];
        const dLat = b[1] - a[1];
        const steps = Math.max(1, Math.ceil(Math.hypot(dLon, dLat) / 1.6));
        for (let s = 0; s < steps; s += 1) {
          pushPoint(out, a[0] + dLon * (s / steps), a[1] + dLat * (s / steps));
        }
      }
    };

    fetch(NATURAL_EARTH_LAND_URL, { signal: abort.signal })
      .then((response) => response.ok ? response.json() as Promise<LandGeoJson> : Promise.reject())
      .then((geoJson) => {
        const dots: LandPoint[] = [];
        for (const feature of geoJson.features ?? []) {
          const geometry = feature.geometry;
          if (!geometry) continue;
          const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
          for (const polygon of polygons) {
            for (const ring of polygon) {
              densifyRing(ring, dots);
            }
          }
        }
        if (dots.length > 200) {
          update(dots);
        }
      })
      .catch(() => undefined);

    return abort;
  }
}
