import { CLIENT_BRANDS, logoMaskUrl, mixHex, popularClientColours } from './client-brand';

describe('client-brand', () => {
  const dark = { text: '#f1f5f9', surface: '#0a0a0a', muted: '#94a3b8' };
  const light = { text: '#0f172a', surface: '#f8f9fa', muted: '#475569' };

  it('uses each brand colour where the brand has one', () => {
    expect(popularClientColours(['Claude', 'Antigravity', 'OpenClaw'], dark))
      .toEqual(['#d97757', '#4285f4', '#e5484d']);
  });

  it('shades black-and-white brands by popularity, strongest first, on either theme', () => {
    const labels = ['Codex', 'Claude', 'Cursor', 'Grok', 'Grok Bot'];
    for (const theme of [dark, light]) {
      const colours = popularClientColours(labels, theme);
      expect(colours[0]).toBe(theme.text);
      expect(colours[1]).toBe('#d97757');
      const greys = [colours[0], colours[2], colours[3], colours[4]];
      expect(new Set(greys).size).toBe(4);
      // Each step moves further from the text colour toward the card.
      const distance = (hex: string) => Math.abs(parseInt(hex.slice(1, 3), 16) - parseInt(theme.text.slice(1, 3), 16));
      expect(greys.map(distance)).toEqual([...greys.map(distance)].sort((a, b) => a - b));
      expect(greys.every((grey) => grey !== theme.surface)).toBeTrue();
    }
  });

  it('gives every black-and-white brand its own grey', () => {
    const mono = Object.keys(CLIENT_BRANDS).filter((label) => CLIENT_BRANDS[label].color === null);
    expect(new Set(popularClientColours(mono, dark)).size).toBe(mono.length);
  });

  it('gives Other and labels without a brand the muted colour', () => {
    expect(popularClientColours(['Other', 'Someone New'], dark)).toEqual(['#94a3b8', '#94a3b8']);
  });

  it('always returns opaque #rrggbb colours', () => {
    const colours = popularClientColours(Object.keys(CLIENT_BRANDS), { text: '#fff', surface: '#000', muted: '#888' });
    expect(colours.every((colour) => /^#[0-9a-f]{6}$/.test(colour))).toBeTrue();
  });

  it('blends hex colours and leaves non-hex input alone', () => {
    expect(mixHex('#ffffff', '#000000', 0.5)).toBe('#808080');
    expect(mixHex('rgb(1, 2, 3)', '#000000', 0.5)).toBe('rgb(1, 2, 3)');
  });

  it('points logos at the provider assets', () => {
    expect(logoMaskUrl('claude.svg')).toBe('url("/assets/providers/claude.svg")');
  });
});
