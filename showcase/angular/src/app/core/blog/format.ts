export function formatInt(locale: string, value: number): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(value);
}

export function formatDate(locale: string, iso: string): string {
  return new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(iso));
}

export function formatPercent(locale: string, fraction: number): string {
  return new Intl.NumberFormat(locale, { style: 'percent' }).format(fraction);
}

export function widthOf(value: number, axis: number): string {
  return `${Number(Math.max(0, Math.min(100, (value / axis) * 100)).toFixed(3))}%`;
}
