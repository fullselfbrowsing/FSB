// ============================================================================
// TAB GLOW - the mark on a tab the autopilot works in while the user is on
// another one (FSB.tabGlow): an orange ring around the site's icon in the tab.
// ============================================================================
// A browser gives an extension no way to light up a tab in the tab strip. The
// tab's icon is the one thing there a page can change, so the glow is drawn
// into it (design-system/decisions/0056).
//
// When. The bar's state says what this tab holds (`glow` in pageState,
// utils/heads-up-controller.js): 'working' for an autopilot run, 'answer' for
// its result. The ring shows while the user is on another tab. It breathes for a
// run and is steady for an answer, which it marks until the user has had the page
// before them once. The worker says when that is (`behind`): while an agent works
// in a tab, Chrome tells the page it is visible wherever the tab is
// (utils/visibility-lease.js). A page that knows it is hidden shows it too, as in
// a window that is covered.
//
// How. One <link rel="icon"> of ours, last in the head, holds a 32px picture:
// the site's own icon inside the ring. A browser may still prefer an icon of
// the page that names its sizes, so the page's icon links are set aside while
// ours shows (their rel is changed) and put back after. A page that looks for its
// icon link then finds ours, so an address it writes there is moved to its own
// (adopt).
//
// The page can read that picture: the link is in its document. So the icon is
// loaded here, by the page's own rules, and only one the page may read itself
// is drawn: its own, or another site's that allows it (CORS). The worker could
// fetch any icon, but then a page could name an address on the user's network
// as its icon and read back what is there. An icon the page may not read
// leaves a dot inside the ring.
//
// Our link carries data-fsb-overlay, so a session recording leaves it out.
// Depends on init.js.

(function () {
  if (window.__FSB_SKIP_INIT__) return;
  const FSB = window.FSB;
  if (!FSB || FSB.tabGlow || window !== window.top) return;

  const SIZE = 32;                 // two device pixels for each point of a tab's 16pt icon
  const ACCENT = '#ff8c00';        // --fsb-ov-accent (design-system/tokens/overlay.css)
  const RING = 4;                  // the ring's width
  const CORNER = 30 / 128;         // the toolbar icon's own rounding (utils/action-icon.js CORNER_RATIO)
  const DIM = 0.45;                // its breathe at the low end (BREATHE_MIN_ALPHA)
  const SWAP_MS = 1200;            // half of its 2.4s breathe: the two pictures take turns. A hidden tab's timers run late, so it is slower there
  const ASIDE = 'icon-aside';      // the rel of a page icon that is set aside
  const OWN = 'tab-glow';

  let kind = null;       // 'working', 'answer' or null
  let answer = '';       // which answer that is
  let behind = false;    // the user is on another tab, as the worker sees it
  let seen = '';         // the answer the user has had before them
  let frames = null;     // { from, bright, dim }: the two pictures and the icon they were drawn from
  let drawing = null;    // the pictures are being drawn
  let link = null;       // our <link>
  let wrote = '';        // the address we gave it
  let timer = null;
  let lit = true;
  let refused = false;   // the page's CSP takes no data: pictures
  const aside = new Map();   // the page's icon links -> the rel they had

  const alive = () => { try { return !!chrome.runtime?.id; } catch (_error) { return false; } };
  const still = () => { try { return !!window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (_error) { return false; } };
  const isIcon = (el) => String(el.getAttribute('rel') || '').toLowerCase().split(/\s+/).includes('icon');
  const address = (el) => { try { return new URL(el.getAttribute('href') || '', document.baseURI || location.href).href; } catch (_error) { return ''; } };

  // The page's own icon links, those set aside included.
  const pageIcons = () => Array.from(document.querySelectorAll('link[rel]')).filter((el) => el !== link && (aside.has(el) || isIcon(el)));

  // The address of the icon to draw: the smallest of the page's that fills the
  // picture, else its largest, else the site's favicon.ico.
  function source() {
    let pick = null;
    let best = -1;
    for (const el of pageIcons()) {
      const sizes = String(el.getAttribute('sizes') || '').toLowerCase();
      const scales = sizes === 'any' || /svg/i.test(el.getAttribute('type') || '');
      const px = scales ? SIZE : parseInt(sizes, 10) || 16;
      const score = px >= SIZE ? 100000 - px : px;
      if (score >= best && el.getAttribute('href')) { best = score; pick = el; }
    }
    if (pick) return address(pick);
    return /^https?:$/.test(location.protocol) ? location.origin + '/favicon.ico' : '';
  }

  // The icon as a picture the canvas may be read with, or null. crossOrigin
  // makes the browser hold it to the page's rules: see the head of this file.
  function picture(url) {
    return new Promise((resolve) => {
      if (!url) { resolve(null); return; }
      const image = new Image();
      image.crossOrigin = 'anonymous';
      image.onload = () => resolve(image);
      image.onerror = () => resolve(null);
      image.src = url;
    });
  }

  // The site's icon inside the ring, or a dot where there is no icon to draw.
  function paint(image, strength) {
    const canvas = document.createElement('canvas');
    canvas.width = SIZE;
    canvas.height = SIZE;
    const c = canvas.getContext('2d');
    const room = SIZE - 2 * (RING + 1);
    if (image) {
      c.drawImage(image, (SIZE - room) / 2, (SIZE - room) / 2, room, room);
    } else {
      c.globalAlpha = strength;
      c.fillStyle = ACCENT;
      c.beginPath();
      c.arc(SIZE / 2, SIZE / 2, SIZE * 0.16, 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = strength;
    c.strokeStyle = ACCENT;
    c.lineWidth = RING;
    c.beginPath();
    c.roundRect(RING / 2, RING / 2, SIZE - RING, SIZE - RING, SIZE * CORNER);
    c.stroke();
    return canvas.toDataURL('image/png');
  }

  async function draw() {
    if (document.readyState === 'loading') {
      // The head is not read yet: the page's icon links are not all there.
      await new Promise((resolve) => document.addEventListener('DOMContentLoaded', resolve, { once: true }));
    }
    const from = source();
    const image = await picture(from);
    for (const use of [image, null]) {
      try {
        return { from, bright: paint(use, 1), dim: paint(use, DIM) };
      } catch (_error) { /* a picture the canvas may not be read with: the ring alone */ }
    }
    return { from, bright: '', dim: '' };
  }

  // FSB's own icon, where the page's CSP takes no data: pictures. One picture, so steady.
  const plain = () => ({ from: frames ? frames.from : '', bright: chrome.runtime.getURL('assets/icon48.png'), dim: '' });

  // An address the page wrote to our link is its new icon. It goes to the link
  // the page would have found if ours were not here, its first one. A page that
  // names no icon keeps our link as its own, and the ring gets another.
  function adopt() {
    const href = link ? link.getAttribute('href') : null;
    if (href === null || href === wrote) return;
    const first = pageIcons()[0];
    if (!first) {
      link.removeAttribute('data-fsb-overlay');
      link = null;
      return;
    }
    first.setAttribute('href', href);
    for (const name of ['type', 'sizes']) {
      if (!link.hasAttribute(name)) continue;
      first.setAttribute(name, link.getAttribute(name));
      link.removeAttribute(name);
    }
    wrote = href;
  }

  function put(href) {
    const head = document.head || document.documentElement;
    if (!href || !head) return;
    adopt();
    for (const el of pageIcons()) {
      if (!isIcon(el)) continue;                 // set aside already
      aside.set(el, el.getAttribute('rel'));     // its rel now, also when the page has set it again
      el.setAttribute('rel', ASIDE);
    }
    if (!link) {
      link = document.createElement('link');
      link.setAttribute('rel', 'icon');
      link.setAttribute('data-fsb-overlay', OWN);
    }
    if (link.getAttribute('href') !== href) link.setAttribute('href', href);
    wrote = href;
    if (link.parentNode !== head || head.children[head.children.length - 1] !== link) head.appendChild(link);   // the last one
  }

  function off() {
    clearInterval(timer);
    timer = null;
    lit = true;
    adopt();
    if (!link && aside.size === 0) return;
    const icons = pageIcons();
    if (link && (icons.length > 0 || !/^https?:$/.test(location.protocol))) {
      // Before the page's links are put back: Chrome looks at a page's icons
      // again when a link changes, and not when one is removed.
      link.remove();
    } else if (link) {
      // The page names no icon. Left without a link the tab would keep our
      // picture, so this one stays and names the site's own.
      link.setAttribute('href', location.origin + '/favicon.ico');
    }
    link = null;
    let told = false;
    for (const [el, rel] of aside) {
      if (el.getAttribute('rel') !== ASIDE) continue;   // the page has set it again: it is the page's to keep
      el.setAttribute('rel', rel);
      told = told || icons.includes(el);
    }
    aside.clear();
    if (!told && icons.length > 0) {
      // The page has swapped its icon links meanwhile, so none of them changed
      // just now. One is set again for Chrome to look.
      const el = icons[icons.length - 1];
      const rel = el.getAttribute('rel');
      el.setAttribute('rel', ASIDE);
      el.setAttribute('rel', rel);
    }
  }

  const breathes = () => kind === 'working' && !!frames.dim && !still();
  const frame = () => (lit || !frames.dim ? frames.bright : frames.dim);

  // Every beat while the ring shows: the next picture, and a look at the page's
  // icons. A page may change them at any time (a mail count, a build that
  // failed), and its new one would take the ring's place.
  function tick() {
    if (!alive()) { off(); return; }
    if (!frames) return;   // being drawn again
    adopt();
    if (!refused && source() !== frames.from) {
      frames = null;
      refresh();
      return;
    }
    lit = breathes() ? !lit : true;
    put(frame());
  }

  function refresh() {
    if (!alive()) { off(); return; }
    const hidden = behind || document.visibilityState === 'hidden';
    if (!hidden && kind === 'answer') seen = answer;
    const on = hidden && (kind === 'working' || (kind === 'answer' && answer !== seen));
    if (!on) { off(); return; }
    if (!frames) {
      if (!drawing) {
        drawing = draw().then((made) => {
          drawing = null;
          frames = refused ? plain() : made;
          refresh();
        });
      }
      return;
    }
    if (!breathes()) lit = true;
    if (!timer) timer = setInterval(tick, SWAP_MS);
    put(frame());
  }

  document.addEventListener('visibilitychange', refresh);
  // A page whose CSP takes no data: pictures refuses ours as well.
  document.addEventListener('securitypolicyviolation', (event) => {
    if (refused || !link || !alive() || event.blockedURI !== 'data' || !/^(img|default)-src/.test(String(event.effectiveDirective || event.violatedDirective || ''))) return;
    refused = true;
    frames = plain();
    refresh();
  });

  FSB.tabGlow = {
    /** What the bar holds in this tab: 'working', 'answer' or null, which answer, and whether the user is on another tab. */
    set(next, id, isBehind) {
      kind = next === 'working' || next === 'answer' ? next : null;
      behind = isBehind === true;
      answer = kind === 'answer' ? String(id || '') : '';
      refresh();
    },
    /** For tests: whether the ring shows, and the pictures. */
    shown: () => !!link,
    frames: () => frames
  };
})();
