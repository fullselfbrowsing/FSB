/* Brand marks and colours for the MCP clients on the /stats Popular chart.
   Every label the telemetry server accepts (MCP_CLIENT_ALLOWLIST in
   showcase/server/src/routes/telemetry.js, minus 'unknown') has an entry;
   tests/stats-chart-overhaul.test.js keeps the two lists in step.

   Logos are files under /assets/providers, drawn as a currentColor mask so a
   mark can be tinted with its slice colour. Brand names are never translated. */

export interface ClientBrand {
  /** Mask file under /assets/providers, or null when the site has no mark. */
  readonly logo: string | null;
  /** Brand colour, or null for a black-and-white brand (shaded per theme). */
  readonly color: string | null;
}

export const CLIENT_BRANDS: Readonly<Record<string, ClientBrand>> = {
  Claude: { logo: 'claude.svg', color: '#d97757' },
  Codex: { logo: 'openai.svg', color: null },
  ChatGPT: { logo: 'openai.svg', color: '#10a37f' },
  Perplexity: { logo: null, color: '#20808d' },
  Windsurf: { logo: null, color: '#0fb5a0' },
  Cursor: { logo: 'cursor.svg', color: null },
  Antigravity: { logo: 'antigravity.svg', color: '#4285f4' },
  OpenCode: { logo: 'opencode.svg', color: null },
  OpenClaw: { logo: 'openclaw.svg', color: '#e5484d' },
  'OpenClaw 🦀': { logo: 'openclaw.svg', color: '#e5484d' },
  Grok: { logo: 'xai.png', color: null },
  Gemini: { logo: 'google.png', color: '#8e75b2' },
  Hermes: { logo: 'hermes.png', color: null },
  Cline: { logo: 'cline.svg', color: null },
  Muse: { logo: 'meta.svg', color: '#0081fb' },
  'Grok Bot': { logo: 'grok-bot.png', color: null },
  Dots: { logo: 'openai.svg', color: null },
};

/** How many clients the chart names in its legend; the rest show on hover. */
export const POPULAR_LEGEND_SIZE = 5;

export interface ClientColourTheme {
  /** Theme text colour (--text-primary). */
  readonly text: string;
  /** Chart card background (--bg-card). */
  readonly surface: string;
  /** Secondary text colour (--text-secondary), used for 'Other' and unknown labels. */
  readonly muted: string;
}

/* Black-and-white brands would vanish in pure black or white on one of the two
   themes, so they get greys blended from the text colour toward the card, the
   most popular of them strongest. One step per black-and-white brand above, so
   no two of them share a grey. */
const MONO_STRENGTHS: readonly number[] = [1, 0.8, 0.64, 0.5, 0.38, 0.28, 0.2, 0.14];

/**
 * One opaque colour per slice, in the order of `labels` (most installs first).
 */
export function popularClientColours(labels: readonly string[], theme: ClientColourTheme): string[] {
  let monoRank = 0;
  return labels.map((label) => {
    const brand = CLIENT_BRANDS[label];
    if (!brand) return toHex(theme.muted) ?? theme.muted;
    if (brand.color) return brand.color;
    const strength = MONO_STRENGTHS[monoRank % MONO_STRENGTHS.length];
    monoRank += 1;
    return mixHex(theme.text, theme.surface, strength);
  });
}

export function logoMaskUrl(file: string): string {
  return `url("/assets/providers/${file}")`;
}

/** `fg` at `strength` over `bg`, as #rrggbb. Falls back to `fg` if either is not hex. */
export function mixHex(fg: string, bg: string, strength: number): string {
  const a = parseHex(fg);
  const b = parseHex(bg);
  if (!a || !b) return fg;
  const channel = (i: number) => Math.round(a[i] * strength + b[i] * (1 - strength));
  return formatHex([channel(0), channel(1), channel(2)]);
}

function toHex(value: string): string | null {
  const rgb = parseHex(value);
  return rgb ? formatHex(rgb) : null;
}

function parseHex(value: string): [number, number, number] | null {
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim());
  if (!match) return null;
  const hex = match[1].length === 3
    ? match[1].split('').map((c) => c + c).join('')
    : match[1];
  return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
}

function formatHex(rgb: readonly number[]): string {
  return `#${rgb.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}
