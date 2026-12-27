/* Finds things on the page that is open, brings them into view and marks them. */

const SHOWN = 'fsb-shown';
const SHOWN_MS = 2800;

const reducedMotion = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;
const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
/** Time for a plane or a scroll to arrive before the next step. */
const settle = (): Promise<void> => pause(reducedMotion() ? 80 : 700);

const rail = (): HTMLElement[] => Array.from(document.querySelectorAll<HTMLElement>('.fsb-depth-go'));
const layers = (): HTMLElement[] => Array.from(document.querySelectorAll<HTMLElement>('.fsb-depth-layer'));
/** A page whose planes stand one under the other and scroll as one (privacy). */
const isFlat = (): boolean => document.querySelector('[data-depth-stage][data-depth-flat]') !== null;
const plain = (text: string | null): string => (text ?? '').replace(/\s+/g, ' ').trim().toLowerCase();

async function until(ready: () => boolean, ms = 5000): Promise<boolean> {
  for (const end = Date.now() + ms; Date.now() < end; ) {
    if (ready()) return true;
    await pause(50);
  }
  return ready();
}

/** Waits until a page that was just opened can be moved through. */
export async function pageReady(): Promise<boolean> {
  const drawn = await until(() => {
    if (!document.querySelector('main h1')) return false;
    const stage = document.querySelector('[data-depth-stage]');
    return stage === null || stage.hasAttribute('data-depth-live');
  });
  await pause(reducedMotion() ? 0 : 150);
  return drawn;
}

/** Moves to the nth plane. A long plane has several entries on the rail; its first is its top. */
async function toPlane(plane: number): Promise<void> {
  if (!isFlat() && !layers()[plane]?.hasAttribute('inert')) return;
  const entry = rail().find((candidate) => candidate.dataset['depthGo'] === String(plane));
  if (!entry) return;
  entry.click();
  await settle();
}

/** Opens the nth view of a page that shows one at a time (Stats). False on any other page. */
async function toView(view: number): Promise<boolean> {
  if (!document.querySelector('[data-view-shown]')) return false;
  const button = document.querySelector<HTMLElement>(`[data-view="${view}"]`);
  // The view on screen has no button in the list.
  if (button) {
    button.click();
    await settle();
  }
  const card = document.querySelector<HTMLElement>('.chart-card');
  if (card) mark(card);
  return true;
}

/**
 * The part of the page that is on screen, by its number in the assistant's index: a view
 * of Stats, a release, or the plane in focus. Undefined where the page has no such parts.
 */
export function sectionShown(plane: number | null): number | undefined {
  const view = document.querySelector<HTMLElement>('[data-view-shown]')?.dataset['viewShown'];
  if (view !== undefined) return Number(view);
  const release = Array.from(document.querySelectorAll('.rn-rail-row')).findIndex((row) => row.getAttribute('aria-current') === 'true');
  return release >= 0 ? release : plane ?? undefined;
}

/** A heading in `scope` with these words, or with more words around them. */
function findHeading(scope: ParentNode, words: string): HTMLElement | null {
  const wanted = plain(words);
  if (!wanted) return null;
  const headings = Array.from(scope.querySelectorAll<HTMLElement>('h1, h2, h3, h4, .faq-question'));
  return headings.find((el) => plain(el.textContent) === wanted) ?? headings.find((el) => plain(el.textContent).includes(wanted)) ?? null;
}

/** Brings the plane or the part of the page an element is on into view. */
async function reveal(el: HTMLElement): Promise<void> {
  const layer = el.closest<HTMLElement>('.fsb-depth-layer');
  if (layer && !isFlat()) await toPlane(layers().indexOf(layer));
  // A plane that fits its window has nothing to scroll; scrolling it would push it off.
  const scrolls = layer === null || layer.hasAttribute('data-scroll') || isFlat();
  const { top, bottom } = el.getBoundingClientRect();
  if (!scrolls || (top >= 80 && bottom <= innerHeight * 0.7)) return;
  el.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'center' });
  await settle();
}

let clearing: ReturnType<typeof setTimeout> | undefined;

function mark(el: HTMLElement): void {
  clearTimeout(clearing);
  document.querySelectorAll(`.${SHOWN}`).forEach((old) => old.classList.remove(SHOWN));
  el.classList.add(SHOWN);
  clearing = setTimeout(() => el.classList.remove(SHOWN), SHOWN_MS);
}

/** A heading together with what it heads, unless that is most of the window. */
function blockOf(heading: HTMLElement): HTMLElement {
  const block = heading.parentElement;
  return block && block.childElementCount > 1 && block.getBoundingClientRect().height < innerHeight * 0.6 ? block : heading;
}

/**
 * Shows a part of the page that is open: its nth section, then the heading with these
 * words inside it. With neither, the page itself is the answer and nothing is marked.
 */
export async function showSection(section: number | undefined, heading: string | undefined): Promise<void> {
  if (section !== undefined) {
    if (await toView(section)) return;
    // On a flat page the way to a heading does not lead past the top of its part.
    if (!isFlat() || !heading) await toPlane(section);
    const release = document.querySelectorAll<HTMLElement>('.rn-rail-row')[section];
    if (release) {
      release.click();
      await settle();
    }
  }
  const part = isFlat() && section !== undefined ? layers()[section] : null;
  const scope = part ?? document.querySelector('.fsb-depth-layer:not([inert])') ?? document.querySelector('main') ?? document;
  const found = heading ? findHeading(scope, heading) ?? findHeading(document.querySelector('main') ?? document, heading) : null;
  if (!found) {
    if (part && heading) await toPlane(section!);
    return;
  }
  await reveal(found);
  mark(blockOf(found));
}

/** Opens a question on Support. Its words, or null when it is not on the page. */
export async function openQuestion(id: string): Promise<string | null> {
  const button = document.querySelector<HTMLElement>(`[aria-controls="faq-${id}"]`);
  if (!button) return null;
  await reveal(button);
  if (button.getAttribute('aria-expanded') !== 'true') button.click();
  mark(button.closest<HTMLElement>('.faq-item') ?? button);
  return (button.textContent ?? '').replace(/\s+/g, ' ').trim();
}

/** The words of a question on Support, before it is opened. */
export function questionText(id: string): string | null {
  return document.querySelector(`[aria-controls="faq-${id}"]`)?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
}
