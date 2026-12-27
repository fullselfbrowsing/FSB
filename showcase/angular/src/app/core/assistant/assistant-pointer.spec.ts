import { openQuestion, sectionShown, showSection } from './assistant-pointer';

/* A depth page in small: the third plane has two entries on the rail, as a long plane
   does, so the place of an entry on the rail is not the number of its plane. */
const PAGE = `
  <main>
    <div class="fsb-depth-layer"><div><h1>Privacy</h1><p>One</p></div></div>
    <div class="fsb-depth-layer" inert><div><h2>What FSB can read</h2><p>Two</p></div></div>
    <div class="fsb-depth-layer" inert><div><h2>Statistics</h2><p>Three</p></div></div>
    <div class="fsb-depth-layer" inert>
      <div class="faq-item"><button class="faq-question" aria-controls="faq-costs" aria-expanded="false"> Is FSB  free? </button></div>
    </div>
  </main>
  <button class="fsb-depth-go" data-depth-go="0"></button>
  <button class="fsb-depth-go" data-depth-go="1" data-depth-sec="0"></button>
  <button class="fsb-depth-go" data-depth-go="1" data-depth-sec="1"></button>
  <button class="fsb-depth-go" data-depth-go="2"></button>
  <button class="fsb-depth-go" data-depth-go="3"></button>`;

describe('what the assistant points at', () => {
  let host: HTMLElement;
  let pressed: string[];

  beforeEach(() => {
    pressed = [];
    host = document.createElement('div');
    host.innerHTML = PAGE;
    document.body.append(host);
    host.addEventListener('click', (event) => {
      const entry = (event.target as HTMLElement).closest<HTMLElement>('.fsb-depth-go');
      if (!entry) return;
      pressed.push(`${entry.dataset['depthGo']}.${entry.dataset['depthSec'] ?? ''}`);
      host.querySelectorAll('.fsb-depth-layer').forEach((plane, at) => plane.toggleAttribute('inert', String(at) !== entry.dataset['depthGo']));
    });
  });

  afterEach(() => host.remove());

  const shown = () => host.querySelector('.fsb-shown')?.textContent?.trim();

  it('goes to a section by its plane, not by its place on the rail', async () => {
    await showSection(2, 'Statistics');
    expect(pressed).toEqual(['2.']);
    expect(shown()).toBe('StatisticsThree');
  });

  it("marks it in the site's orange, on a page with an accent of its own, too", async () => {
    const site = document.body.appendChild(document.createElement('i'));
    site.style.color = 'var(--primary)';
    const orange = getComputedStyle(site).color;
    site.remove();
    host.style.setProperty('--primary', 'blue');
    await showSection(2, 'Statistics');
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(getComputedStyle(host.querySelector('.fsb-shown')!).outlineColor).toBe(orange);
  });

  it('goes to the top of a long plane', async () => {
    await showSection(1, undefined);
    expect(pressed).toEqual(['1.0']);
    expect(shown()).toBeUndefined();
  });

  it('stays where it is when that is the place, and finds a heading on another plane', async () => {
    await showSection(0, undefined);
    expect(pressed).toEqual([]);
    await showSection(undefined, 'what fsb can read');
    expect(pressed).toEqual(['1.0']);
    expect(shown()).toBe('What FSB can readTwo');
  });

  it('finds its way on a flat page, where no part is out of reach', async () => {
    const main = host.querySelector('main')!;
    main.setAttribute('data-depth-stage', '');
    main.setAttribute('data-depth-flat', '');
    main.querySelectorAll('.fsb-depth-layer').forEach((plane) => plane.removeAttribute('inert'));
    await showSection(2, 'Statistics');
    expect(pressed).toEqual([]);
    expect(shown()).toBe('StatisticsThree');
    await showSection(1, undefined);
    expect(pressed).toEqual(['1.0']);
    await showSection(2, 'words that are not there');
    expect(pressed).toEqual(['1.0', '2.']);
  });

  it('opens a view of Stats by its number, and marks the chart', async () => {
    host.innerHTML = `
      <main><h1>Stats</h1><div class="chart-card">Chart</div>
        <button data-view-shown="0">Stars</button><ul><li><button data-view="1">Commits</button></li><li><button data-view="2">Active now</button></li></ul>
      </main>`;
    const opened: (string | undefined)[] = [];
    host.querySelectorAll<HTMLElement>('[data-view]').forEach((button) => button.addEventListener('click', () => opened.push(button.dataset['view'])));
    await showSection(2, 'Active now');
    expect(opened).toEqual(['2']);
    expect(shown()).toBe('Chart');
    // The view on screen is not in the list, and is not pressed again.
    await showSection(0, 'Stars');
    expect(opened).toEqual(['2']);
    expect(shown()).toBe('Chart');
  });

  it('knows which part of the page is on screen', () => {
    expect(sectionShown(2)).toBe(2);
    expect(sectionShown(null)).toBeUndefined();
    host.innerHTML = '<div class="rn-rail-row"></div><div class="rn-rail-row" aria-current="true"></div>';
    expect(sectionShown(null)).toBe(1);
    host.innerHTML = '<button data-view-shown="4">Popular</button>';
    expect(sectionShown(null)).toBe(4);
  });

  it('opens a question once and says its words', async () => {
    const button = host.querySelector<HTMLElement>('.faq-question')!;
    let presses = 0;
    button.addEventListener('click', () => { presses += 1; button.setAttribute('aria-expanded', 'true'); });
    expect(await openQuestion('costs')).toBe('Is FSB free?');
    expect(await openQuestion('costs')).toBe('Is FSB free?');
    expect(presses).toBe(1);
    expect(pressed).toEqual(['3.']);
    expect(await openQuestion('nothing')).toBeNull();
  });
});
