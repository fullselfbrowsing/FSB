// ============================================================================
// TAB GLOW - the mark on a tab the autopilot or an agent works in (FSB.tabGlow):
// the site's icon in the tab, redrawn in orange with a glow around it.
// ============================================================================
// A browser gives an extension no way to light up a tab in the tab strip. The
// tab's icon is the one thing there a page can change, so the glow is drawn
// into it (design-system/decisions/0056, 0064 for its look, 0065 for who gets
// it, and 0089 for the tab in front and the one clock).
//
// When. The bar's state says what this tab holds (`glow` in pageState,
// utils/heads-up-controller.js): 'working' for a run or an outside agent,
// 'answer' for a run's result. Work is marked wherever the user is, and the mark
// takes turns with the site's own icon. An answer is marked while the user is on
// another tab, steady, until they have had the page before them once. The worker
// says when that is (`behind`): while an agent works in a tab, Chrome tells the
// page it is visible wherever the tab is (utils/visibility-lease.js). A page that
// knows it is hidden counts as behind too, as in a window that is covered.
//
// One clock. Which of the two pictures shows follows from the time of day alone,
// so all marked tabs change together, and nothing has to go between them. macOS
// holds back the timers of a tab behind by up to 200 ms, whatever FSB does. Chrome
// draws its tab strip 200 ms after the first change, with all that came by then.
// So the tab in front changes a little after the beat (LATER_MS): on the beat it
// would start that wait too soon for the late ones.
//
// How. One <link rel="icon"> of ours, last in the head, holds a 32px picture:
// the site's icon in orange, a little smaller, with a glow that follows its
// shape. A browser may still prefer an icon of the page that names its sizes,
// so the page's icon links are set aside while ours shows (their rel is
// changed) and put back after. A page that looks for its icon link then finds
// ours, so an address it writes there is moved to its own (adopt).
//
// The page can read that picture: the link is in its document. So the icon is
// loaded here, by the page's own rules, and only one the page may read itself
// is drawn: its own, or another site's that allows it (CORS). The worker could
// fetch any icon, but then a page could name an address on the user's network
// as its icon and read back what is there. An icon the page may not read
// leaves an orange dot.
//
// Safari marks the tab in its title instead (decision 0070, at the end of this
// file): it does not look at a page's icon again after the page has loaded.
//
// Our link carries data-fsb-overlay, so a session recording leaves it out.
// Depends on init.js.

(function () {
  if (window.__FSB_SKIP_INIT__) return;
  const FSB = window.FSB;
  if (!FSB || FSB.tabGlow || window !== window.top) return;

  const SIZE = 32;                 // two device pixels for each point of a tab's 16pt icon
  const ROOM = 24;                 // the icon's size in it. The 4px left on each side hold the glow
  const ACCENT = '#ff8c00';        // --fsb-ov-accent (design-system/tokens/overlay.css)
  const RGB = [1, 3, 5].map((at) => parseInt(ACCENT.slice(at, at + 2), 16));
  const DEEP = 0.62;               // the darkest tone of the redrawn icon: the accent, this far toward black
  const PALE = 0.82;               // its lightest: the accent, this far toward white
  const HALO = [[4, 0.9], [4, 0.9]];   // the glow: [blur, strength] of each pass. A blur wider than the margin would be cut off square at the picture's edge
  const DIM = 0.45;                // a dot's low beat: the toolbar icon's breathe at its low end (BREATHE_MIN_ALPHA)
  const SWAP_MS = 1200;            // half of the toolbar icon's 2.4s breathe: the two pictures take turns. A hidden tab's timers run late, so its picture may change late
  const LATER_MS = 100;            // how long after the beat the tab in front changes
  const STAY_MS = 5000;            // a page that was to go and is still here after this long stays (a download, "Leave site?" answered with no)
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
  let leaving = false;   // the page is about to go: no mark
  let refused = false;   // the page's CSP takes no data: pictures
  let title = null;      // Safari: what writes the mark into the title
  const aside = new Map();   // the page's icon links -> the rel they had

  const away = () => behind || document.visibilityState === 'hidden';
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

  const tone = (alpha) => 'rgba(' + RGB.join(', ') + ', ' + alpha + ')';

  function sheet(size, read) {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const c = canvas.getContext('2d', read ? { willReadFrequently: true } : undefined);
    c.imageSmoothingQuality = 'high';
    return { canvas, c };
  }

  // The icon redrawn in orange, `size` px square. Its main tone (the middle
  // lightness of its solid pixels) becomes the accent, lighter pixels go toward
  // white and darker ones toward black, so the icon keeps its drawing. Each
  // pixel keeps its alpha. Throws for a picture the canvas may not be read with.
  function recolour(image, size) {
    const { canvas, c } = sheet(size, true);
    c.drawImage(image, 0, 0, size, size);
    const data = c.getImageData(0, 0, size, size);
    const p = data.data;
    const light = new Float32Array(size * size);
    const solid = [];
    for (let i = 0; i < light.length; i += 1) {
      light[i] = (0.2126 * p[i * 4] + 0.7152 * p[i * 4 + 1] + 0.0722 * p[i * 4 + 2]) / 255;
      if (p[i * 4 + 3] >= 128) solid.push(light[i]);
    }
    solid.sort((a, b) => a - b);
    const main = solid.length ? solid[solid.length >> 1] : 0.5;
    for (let i = 0; i < light.length; i += 1) {
      const up = light[i] >= main;
      const far = up
        ? (main > 0.995 ? 0 : (light[i] - main) / (1 - main)) * PALE
        : ((main - light[i]) / main) * DEEP;
      for (let k = 0; k < 3; k += 1) p[i * 4 + k] = RGB[k] + ((up ? 255 : 0) - RGB[k]) * far;
    }
    c.putImageData(data, 0, 0);
    return canvas;
  }

  // The glow of what `shape` draws, and nothing of the shape itself: it is drawn
  // off the canvas and only its shadow falls back on it.
  function halo(c, strength, shape) {
    const far = SIZE * 4;
    c.save();
    c.shadowOffsetX = far;
    c.translate(-far, 0);
    for (const [blur, share] of HALO) {
      c.shadowColor = tone(strength * share);
      c.shadowBlur = blur;
      shape();
    }
    c.restore();
  }

  function dot(c) {
    c.fillStyle = ACCENT;
    c.beginPath();
    c.arc(SIZE / 2, SIZE / 2, SIZE * 0.2, 0, Math.PI * 2);
    c.fill();
  }

  // One of the two pictures. The bright one: the icon in orange, with its glow.
  // The low one: the site's own icon, the same size. Where there is no icon to
  // draw, an orange dot with the glow. It has no icon to turn to, so its low
  // picture is the same one, dimmed.
  function paint(image, bright) {
    const { canvas, c } = sheet(SIZE);
    const at = (SIZE - ROOM) / 2;
    if (!image) {
      const whole = sheet(SIZE);
      halo(whole.c, 1, () => dot(whole.c));
      dot(whole.c);
      c.globalAlpha = bright ? 1 : DIM;
      c.drawImage(whole.canvas, 0, 0);
    } else if (bright) {
      const orange = recolour(image, ROOM);
      halo(c, 1, () => c.drawImage(orange, at, at));
      c.drawImage(orange, at, at);
    } else {
      c.drawImage(image, at, at, ROOM, ROOM);
    }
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
        return { from, bright: paint(use, true), dim: paint(use, false) };
      } catch (_error) { /* a picture the canvas may not be read with: the dot */ }
    }
    return { from, bright: '', dim: '' };
  }

  // FSB's own icon, where the page's CSP takes no data: pictures. One picture, so steady.
  const plain = () => ({ from: frames ? frames.from : '', bright: chrome.runtime.getURL('assets/icon48.png'), dim: '' });

  // An address the page wrote to our link is its new icon. It goes to the link
  // the page would have found if ours were not here, its first one. A page that
  // names no icon keeps our link as its own, and the mark gets another.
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
    clearTimeout(timer);
    timer = null;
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

  // A run's mark takes turns with its low picture. An answer's is steady.
  const breathes = () => kind === 'working' && !!frames.dim && !still();
  const lit = () => !breathes() || Math.floor(Date.now() / SWAP_MS) % 2 === 0;
  const frame = () => (lit() ? frames.bright : frames.dim);

  // The next beat is on the clock's next multiple of SWAP_MS in every tab, and a
  // little after it in the one in front. One that comes a moment early shows the
  // same picture again, and the next is due right after.
  function wait() {
    clearTimeout(timer);
    timer = setTimeout(tick, SWAP_MS - (Date.now() - (away() ? 0 : LATER_MS)) % SWAP_MS);
  }

  // Every beat while the mark shows: the picture that is due, and a look at the
  // page's icons. A page may change them at any time (a mail count, a build that
  // failed), and its new one would take the mark's place.
  function tick() {
    if (!alive()) { off(); return; }
    wait();
    if (!frames) return;   // being drawn again
    adopt();
    if (!refused && source() !== frames.from) {
      frames = null;
      refresh();
      return;
    }
    const due = frame();
    // A page that has been hidden for five minutes gets its timers once a minute,
    // and a minute is 25 rounds of the two pictures: the same one is due each time.
    // Chrome gives the timers back for three seconds when a page changes its icon,
    // and an address set again is no change. So the other picture goes in first.
    if (breathes() && wrote === due && document.visibilityState === 'hidden') put(due === frames.bright ? frames.dim : frames.bright);
    put(due);
  }

  function refresh() {
    if (!alive()) { off(); return; }
    const hidden = away();
    if (!hidden && kind === 'answer') seen = answer;
    const unseen = hidden && kind === 'answer' && answer !== seen;
    if (title) { title.sign(unseen || (hidden && kind === 'working') ? kind : null); return; }
    if (leaving) return;
    if (!unseen && kind !== 'working') { off(); return; }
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
    if (!timer) wait();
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
    /** For tests: whether the mark shows, and the pictures. */
    shown: () => (title ? title.shown() : !!link),
    frames: () => frames
  };

  // ---- Safari: the mark in the title ---------------------------------------------
  // Safari asks a page for its icon once, as the page finishes loading, and keeps
  // the answer for every tab, bookmark and history entry of that address. A change
  // after that is not seen, and an icon of ours in place at that moment would stay
  // when the task is long over. The title is what Safari does follow: a half
  // circle before it while someone works in the tab, a full one for an answer. It
  // does not take turns, since Safari writes each new title into its history.
  //
  // The space after the sign is a no-break one, which tells our sign from the dot
  // some editors put before the name of an unsaved file. FSB reads the page's
  // title without it: here, in this world of ours, and in the worker
  // (FsbPlatform.pageTitle).
  function titleMark() {
    const SIGNS = { working: '\u25D0\u00A0', answer: '\u25CF\u00A0' };
    const own = (text) => String(text || '').replace(/[\u25D0\u25CF]\u00A0/g, '');
    const real = Object.getOwnPropertyDescriptor(Document.prototype, 'title');
    const host = location.hostname;
    let sign = '';
    let lent = null;     // a <title> of ours, with the site's name, for a page that has none

    function write() {
      if (lent && own(lent.textContent) !== host) lent = null;   // the page has put its title there
      if (lent && (!sign || document.head.querySelectorAll('title').length > 1)) { lent.remove(); lent = null; }
      const now = real.get.call(document);
      const page = own(now);
      if (sign && !page) {
        if (document.readyState === 'loading' || !document.head || !host) return;   // its title may still come
        lent = document.createElement('title');
        lent.textContent = sign + host;
        document.head.appendChild(lent);
      } else if (now !== sign + page) {
        real.set.call(document, sign + page);
      }
    }

    // A page may change its title at any time, and one that puts an old title
    // back may put our sign back with it.
    const watch = new MutationObserver(() => { if (alive()) write(); else watch.disconnect(); });
    if (window.__FSB_TITLE_WATCH__) window.__FSB_TITLE_WATCH__.disconnect();   // of a run of this script before this one
    window.__FSB_TITLE_WATCH__ = watch;
    let watching = false;

    Object.defineProperty(document, 'title', {
      configurable: true,
      get: () => own(real.get.call(document)),
      set: (text) => { real.set.call(document, text); }
    });
    document.addEventListener('DOMContentLoaded', write, { once: true });
    window.addEventListener('pagehide', () => { sign = ''; write(); });   // what the history keeps
    window.addEventListener('pageshow', (event) => { if (event.persisted) refresh(); });

    return {
      sign(next) {
        sign = next ? SIGNS[next] : '';
        if (sign && !watching) {
          watching = true;
          watch.observe(document.head || document.documentElement, { childList: true, subtree: true, characterData: true });
        }
        write();
        clearInterval(timer);   // a script the extension left behind takes its sign away
        timer = sign ? setInterval(() => { if (!alive()) { clearInterval(timer); sign = ''; write(); } }, 5000) : null;
      },
      shown: () => sign !== ''
    };
  }
  try {
    if (chrome.runtime.getURL('').startsWith('safari-web-extension:')) title = titleMark();
  } catch (_error) { /* no mark: the bar on the page still says it */ }

  // ---- Elsewhere: the page's own icon for the history ------------------------------
  // The browser's history keeps the icon a page had as it was left, and at
  // pagehide it is too late to change that. So the mark goes as soon as the page
  // is to go, and comes back if the page stays. `leaving` holds it back until
  // then: a page on its way out still gets visibilitychange.
  if (!title) {
    let back = null;
    const stays = () => { clearTimeout(back); leaving = false; refresh(); };
    window.addEventListener('beforeunload', () => {
      leaving = true;
      off();
      clearTimeout(back);
      back = setTimeout(stays, STAY_MS);
    });
    window.addEventListener('pageshow', (event) => { if (event.persisted) stays(); });   // back from the back-forward cache
  }
})();
