import { ChangeDetectorRef, Component, ElementRef, HostListener, Input, LOCALE_ID, OnChanges, inject } from '@angular/core';
import type { Chart, Plugin, Scale } from 'chart.js';
import { ChartRange, DAY, type DateWindow } from '../../core/stats/chart-range';

type Edge = 'start' | 'end';
type Gesture = DateWindow & {
  part: 'plot' | 'track' | Edge;
  origin: number;
  width: number;
  distance: number;
};

// Draw in the canvas coordinate system so the marker follows Chart.js layout
// changes, including resizes outside Angular's change detection.
export function chartNotePlugin(range: ChartRange, accent: string): Plugin<'line'> {
  return {
    id: 'chart-note',
    afterDatasetsDraw({ ctx, chartArea, scales }) {
      const point = range.visible[range.noteIndex];
      if (!point) return;
      const x = scales['x'].getPixelForValue(point.x);
      ctx.save();
      ctx.strokeStyle = ctx.fillStyle = accent;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(x, chartArea.top + 10);
      ctx.lineTo(x, chartArea.bottom);
      ctx.stroke();
      ctx.translate(x, chartArea.top + 5);
      ctx.rotate(Math.PI / 4);
      ctx.fillRect(-3.5, -3.5, 7, 7);
      ctx.restore();
    },
  };
}

@Component({
  selector: 'app-chart-explorer',
  templateUrl: './chart-explorer.component.html',
  styleUrl: './chart-explorer.component.scss',
  host: {
    '(pointerleave)': 'leave($event)',
    '(keydown.escape)': 'clearInspection()',
  },
})
export class ChartExplorerComponent implements OnChanges {
  @Input({ required: true }) range!: ChartRange;
  @Input({ required: true }) label!: string;
  readonly day = DAY;
  readonly edges = ['start', 'end'] as const;
  readonly rangeLabel = $localize`:@@stats.explore.range:Date range`;
  readonly startLabel = $localize`:@@stats.explore.start:Start date`;
  readonly endLabel = $localize`:@@stats.explore.end:End date`;
  readonly allLabel = $localize`:@@stats.explore.all:All`;
  readonly resetLabel = $localize`:@@stats.explore.reset:Reset chart`;
  readonly minusLabel = $localize`:@@stats.explore.out:Zoom out`;
  readonly plusLabel = $localize`:@@stats.explore.in:Zoom in`;
  /** Show 4.13B instead of 4,126,000,000. */
  @Input() compact = false;
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly changes = inject(ChangeDetectorRef);
  private readonly locale = inject(LOCALE_ID);
  private readonly dateFormat = new Intl.DateTimeFormat(this.locale, {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
  });
  private readonly numberFormat = new Intl.NumberFormat(this.locale);
  private readonly compactFormat = new Intl.NumberFormat(this.locale, { notation: 'compact', maximumFractionDigits: 2 });
  private readonly days = new Intl.NumberFormat(this.locale, { style: 'unit', unit: 'day', unitDisplay: 'narrow' });
  private readonly years = new Intl.NumberFormat(this.locale, { style: 'unit', unit: 'year', unitDisplay: 'narrow' });
  private chart?: Chart<'line'>;
  private pointers = new Map<number, number>();
  gesture?: Gesture;

  // An archive response can prepend dates to a chart already being inspected.
  // Keep the selected observation anchored to its UTC day across refreshes.
  private cursorDay?: number;
  get cursor() {
    return this.cursorDay === undefined ? -1 : this.range.nearest(this.cursorDay);
  }

  set cursor(index: number) {
    this.cursorDay = this.range.visible[index]?.x;
  }

  ngOnChanges() {
    this.clearInspection();
  }

  connect(chart: Chart<'line'>) {
    this.chart = chart;
    if (!this.range.initial) this.draw();
    this.realign();
  }

  // The chart is built and resized outside Angular's change detection. Move the
  // crosshair and its details to where the inspected point is now.
  realign() {
    if (this.cursor >= 0) this.changes.detectChanges();
  }

  presetName(days: number) {
    const text = days === 365 ? this.years.format(1) : this.days.format(days);
    return this.locale === 'en' ? text.toUpperCase() : text;
  }

  get chosen() {
    const selected = this.range.selected;
    if (this.range.span === this.range.extent) return 'all';
    return typeof selected === 'number' && this.range.presets.includes(selected) ? selected : 'custom';
  }

  date(value: number) { return this.dateFormat.format(value); }
  get dates() { return this.dateFormat.formatRange(this.range.start, this.range.end); }
  get marker() {
    const chart = this.chart;
    const point = this.range.visible[this.cursor];
    if (!chart?.chartArea || !point) return;
    const { left, top, width, height } = chart.chartArea;
    const pixel = chart.scales['x'].getPixelForValue(point.x);
    return {
      left, top, width, height,
      x: pixel - left,
      offset: `${-100 * pixel / chart.width}%`,
      y: chart.scales['y'].getPixelForValue(point.y) - top,
      date: this.date(point.x),
      value: (this.compact ? this.compactFormat : this.numberFormat).format(point.y),
      exact: this.numberFormat.format(point.y),
      note: point.note,
    };
  }

  get valueText() {
    const m = this.marker;
    return m ? [m.date, m.exact, m.note].filter(Boolean).join(' · ') : this.dates;
  }

  // Only changes to the selected dates require a chart update.
  private draw() {
    const chart = this.chart;
    if (!chart?.options?.scales) return;
    const range = this.range;
    const dataset = chart.data.datasets[0];
    dataset.data = range.drawn;
    dataset.pointRadius = range.drawn.length === 1 ? 3 : 0;
    const x = chart.options.scales['x']!;
    const bounded = range.extent > 0;
    x.min = bounded ? range.start : undefined;
    x.max = bounded ? range.end : undefined;
    // Resolve small changes in a zoomed window without changing the resting scale.
    const zoomed = !range.initial && range.span < range.extent && range.drawn.length > 1;
    const y = chart.options.scales['y']!;
    if (y.type === 'linear') {
      y.beginAtZero = !zoomed;
      y.ticks!.precision = zoomed ? 0 : undefined;
      // Chart.js scales to the points inside the range. Leave room for the line
      // where it runs on to a point outside. Infinity means there is none.
      y.suggestedMin = Math.min(...range.edges);
      y.suggestedMax = Math.max(...range.edges);
    }
    chart.update('none');
  }

  clearInspection() {
    this.clearGesture();
    this.cursor = -1;
  }

  leave(event: PointerEvent) {
    if (event.pointerType !== 'touch' && !this.gesture) this.cursor = -1;
  }

  @HostListener('document:pointerdown', ['$event'])
  outside(event: PointerEvent) {
    if (!this.host.nativeElement.contains(event.target as Node)) this.clearInspection();
  }

  focusPlot() {
    if (this.cursor < 0) this.cursor = this.range.visible.length - 1;
  }

  chooseOption(event: Event) {
    const value = (event.target as HTMLSelectElement).value;
    if (value === 'custom') return;
    this.select(value === 'all' ? 'all' : Number(value));
  }

  select(choice: 'all' | 'default' | number) {
    this.range.select(choice);
    this.changed();
  }

  zoom(factor: number, anchor = 0.5) {
    if (!this.range.extent || (factor > 1 && this.range.span === this.range.extent) ||
        (factor < 1 && this.range.span <= DAY)) return;
    const previous = this.range.visible;
    this.range.zoom(factor, anchor);
    if (previous !== this.range.visible) this.changed();
  }

  private changed() {
    const focused = this.host.nativeElement.querySelector('.plot:focus-visible');
    this.cursor = focused ? this.range.visible.length - 1 : -1;
    this.draw();
  }

  private fraction(clientX: number) {
    const area = this.chart!.chartArea;
    const x = clientX - this.host.nativeElement.getBoundingClientRect().left;
    return Math.max(0, Math.min(1, (x - area.left) / area.width));
  }

  private inspect(clientX: number, clientY?: number) {
    const chart = this.chart!;
    // Give the diamond a thumb-sized target even when All packs several
    // dates into one pixel. Keep the rest of the plot free for scrubbing.
    const note = this.range.visible[this.range.noteIndex];
    if (note && clientY !== undefined) {
      const box = this.host.nativeElement.getBoundingClientRect();
      if (Math.abs(clientX - box.left - chart.scales['x'].getPixelForValue(note.x)) <= 22 &&
          Math.abs(clientY - box.top - chart.chartArea.top - 5) <= 22) {
        this.cursor = this.range.noteIndex;
        return;
      }
    }
    const pixel = chart.chartArea.left + this.fraction(clientX) * chart.chartArea.width;
    this.cursor = this.range.nearest(chart.scales['x'].getValueForPixel(pixel) ?? this.range.last);
  }

  wheel(event: WheelEvent) {
    if (!(event.ctrlKey || event.metaKey || event.altKey) || !this.range.extent || !this.chart) return;
    event.preventDefault();
    // Browsers report a trackpad pinch as many small steps that add up to
    // 100 * ln(scale). The limit keeps one notch of a mouse wheel near 1.5x.
    const delta = Math.max(-40, Math.min(40, event.deltaY));
    this.zoom(Math.exp(delta / 100), this.fraction(event.clientX));
    this.inspect(event.clientX);
  }

  down(event: PointerEvent, part: Gesture['part']) {
    if (!this.chart || event.button !== 0 || this.pointers.size >= 2) return;
    if (this.gesture && (part !== 'plot' || this.gesture.part !== 'plot')) return;
    const el = event.currentTarget as HTMLElement;
    el.setPointerCapture(event.pointerId);
    this.pointers.set(event.pointerId, event.clientX);
    const [a, b] = this.pointers.values();
    const { start, end } = this.range;
    const width = part === 'plot' ? this.chart.chartArea.width : el.parentElement!.clientWidth;
    this.gesture = {
      part, start, end, width,
      origin: b === undefined ? a : (a + b) / 2,
      distance: b === undefined ? 0 : Math.max(1, Math.abs(b - a)),
    };
    if (part === 'plot') this.inspect(event.clientX, event.clientY);
  }

  move(event: PointerEvent) {
    if (!this.chart) return;
    const g = this.gesture;
    if (!g) {
      if (event.pointerType !== 'touch') {
        this.inspect(event.clientX, event.clientY);
      }
      return;
    }
    if (!this.pointers.has(event.pointerId)) return;
    this.pointers.set(event.pointerId, event.clientX);
    const delta = (event.clientX - g.origin) / g.width;
    const span = g.end - g.start;
    const range = this.range;
    const previous = range.visible;
    if (g.distance) {
      const [a, b] = this.pointers.values();
      const fraction = this.fraction(g.origin);
      const next = Math.min(range.extent, Math.max(DAY, span * g.distance / Math.max(1, Math.abs(a - b))));
      const start = g.start + span * fraction - next * this.fraction((a + b) / 2);
      range.move(start, start + next);
    } else if (g.part === 'start' || g.part === 'end') {
      range.resize(g.part, g[g.part] + delta * range.extent);
    } else if (g.part === 'plot' && (span === range.extent || Math.abs(event.clientX - g.origin) < 4)) {
      this.inspect(event.clientX, event.clientY);
      return;
    } else {
      const shift = delta * (g.part === 'plot' ? -span : range.extent);
      range.move(g.start + shift, g.end + shift);
    }
    if (previous !== range.visible) this.changed();
  }

  end(event: PointerEvent) {
    if (!this.pointers.has(event.pointerId)) return;
    this.clearGesture();
    if (event.pointerType === 'mouse' && !this.host.nativeElement.matches(':hover')) this.cursor = -1;
  }

  private clearGesture() {
    this.pointers.clear();
    this.gesture = undefined;
  }

  key(event: KeyboardEvent, edge?: Edge) {
    const r = this.range;
    const direction = event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? -1 : 1;
    const step = Math.max(DAY, Math.round(r.span / DAY / 2) * DAY);
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    switch (event.key) {
      case '+': case '=': this.zoom(0.5); break;
      case '-': this.zoom(2); break;
      case '0': this.select('default'); break;
      case 'PageUp': case 'PageDown': {
        const shift = event.key === 'PageUp' ? -step : step;
        r.move(r.start + shift, r.end + shift);
        this.changed();
        break;
      }
      case 'ArrowLeft': case 'ArrowRight': case 'ArrowUp': case 'ArrowDown':
      case 'Home': case 'End':
        if (edge) {
          r.resize(edge, event.key === 'Home' ? r.first : event.key === 'End' ? r.last : r[edge] + direction * DAY);
          this.changed();
        } else {
          const last = r.visible.length - 1;
          this.cursor = event.key === 'Home' ? 0 : event.key === 'End' ? last :
            Math.min(last, Math.max(0, this.cursor + direction));
        }
        break;
      default: return;
    }
    event.preventDefault();
  }
}

// Runs `done` once a resized chart has its new layout; onResize is called before
// that. Declared last because messages.xlf pins the lines of the labels above.
export function chartResizePlugin(done: () => void): Plugin<'line'> {
  return {
    id: 'chart-resize',
    afterUpdate(_chart, { mode }) {
      if (mode === 'resize') done();
    },
  };
}

// Whole days at even distances, the first and last included, and only as many as fit side
// by side. Chart.js would pick round numbers of milliseconds, which are uneven dates.
export function spreadDates(label: (value: number) => string) {
  return (scale: Scale) => {
    const { min, max, ctx, chart } = scale;
    const days = Math.round((max - min) / DAY);
    if (days < 1) return;
    const { size, family } = chart.options.font!;
    ctx.save();
    ctx.font = `${size}px ${family}`;
    const widest = Math.max(ctx.measureText(label(min)).width, ctx.measureText(label(max)).width);
    ctx.restore();
    // The labels at both ends stick out by half. The scale's own width does not know yet.
    const plot = chart.width - widest / 2 - Math.max(widest / 2, chart.scales['y']?.width ?? 0);
    let gaps = Math.min(7, days);
    // Whole days make some steps shorter than others, so the shortest has to fit.
    while (gaps > 1 && Math.floor(days / gaps) / days * plot < widest + 12) gaps--;
    scale.ticks = Array.from({ length: gaps + 1 }, (_, i) => ({ value: min + Math.round(i * days / gaps) * DAY }));
  };
}
