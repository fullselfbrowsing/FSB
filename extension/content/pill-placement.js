// Docking lives outside the animated pill. The same wrapper positions the vault
// sheet, whose iframe changes its DOM parent only for a page's modal dialog.
(function () {
  'use strict';
  if (window.__FSB_SKIP_INIT__) return;
  const FSB = window.FSB;
  const preference = globalThis.FsbPillPosition;
  const placements = new Set();
  const obstacles = new Map();
  const GAP = 8;
  const REACH_MS = 250;   // how often the pill looks for a modal dialog over it

  const CSS = `
    .pill-area {
      --pill-left: max(16px, env(safe-area-inset-left));
      --pill-right: max(16px, env(safe-area-inset-right));
      --pill-top: max(16px, env(safe-area-inset-top));
      --pill-bottom: max(16px, env(safe-area-inset-bottom));
      position: fixed; inset: var(--pill-top) var(--pill-right) var(--pill-bottom) var(--pill-left);
      container-type: inline-size; pointer-events: none;
    }
    .pill-area[hidden], .pill-preview[hidden] { display: none; }
    .pill-dock {
      position: absolute; width: max-content; max-width: 100%;
      --pill-lift: 0px; --pill-origin-y: top; --pill-enter-y: -16px; --pill-detail-y: -6px;
    }
    .pill-dock[data-edge="top"] { top: 0; }
    .pill-dock[data-edge="bottom"] {
      bottom: var(--pill-lift); --pill-origin-y: bottom; --pill-enter-y: 16px; --pill-detail-y: 6px;
    }
    .pill-dock[data-side="left"] { left: 0; --pill-origin-x: 28px; --pill-reveal-x: -10px; }
    .pill-dock[data-side="center"] {
      left: 0; --pill-origin-x: 50%; --pill-reveal-x: 0px;
      /* Center in the viewport, stopping at either safe inset if the pill is wide. */
      translate: clamp(0px, calc(50cqw + (var(--pill-right) - var(--pill-left)) / 2 - 50%), calc(100cqw - 100%)) 0;
    }
    .pill-dock[data-side="right"] { right: 0; --pill-origin-x: calc(100% - 28px); --pill-reveal-x: 10px; }
    .pill-dock.draggable { cursor: pointer; touch-action: none; user-select: none; pointer-events: var(--fsb-pill-hit, auto); }
    .pill-dock.draggable::before {
      content: ''; position: absolute; top: 50%; left: 0; width: 100%; height: max(100%, 44px);
      translate: 0 -50%; border-radius: 18px;
    }
    .pill-dock.dragging {
      inset: var(--drag-y) auto auto var(--drag-x); translate: none; cursor: grabbing;
    }
    .pill-preview { position: absolute; border: 2px dashed currentColor; opacity: 0.65; border-radius: 18px; pointer-events: none; }
  `;

  function clamp(value, max) {
    return Math.max(0, Math.min(value, max));
  }

  // All rects are viewport-relative. Dock coordinates are relative to the safe area.
  function slot(position, area, width, height, occupied, viewportCenter) {
    const [edge, side] = position.split('-');
    const room = Math.max(0, area.width - width);
    const x = side === 'center' ? clamp(viewportCenter - area.left - width / 2, room) : side === 'right' ? room : 0;
    let lift = 0;
    if (edge === 'bottom') {
      const left = area.left + x;
      for (const rect of occupied) {
        if (rect.width && rect.height && rect.right > left && rect.left < left + width &&
            rect.top < area.bottom && rect.bottom > area.bottom - height - GAP) {
          lift = Math.max(lift, area.bottom - rect.top + GAP);
        }
      }
      lift = clamp(lift, area.height - 44);
    }
    return { x, y: edge === 'top' ? 0 : Math.max(0, area.height - height - lift), lift };
  }

  const observer = new ResizeObserver(() => placements.forEach(placement => placement.refresh()));

  function setObstacle(name, element) {
    const previous = obstacles.get(name);
    if (previous === element || (!element && !previous)) return;
    if (previous) observer.unobserve(previous);
    if (element) {
      obstacles.set(name, element);
      observer.observe(element);
    } else {
      obstacles.delete(name);
    }
    placements.forEach(placement => placement.refresh());
  }

  // The page's topmost open modal dialog at a point, through open shadow roots.
  function modalAt(x, y) {
    let hit = document.elementFromPoint(x, y);
    while (hit?.shadowRoot) {
      const inner = hit.shadowRoot.elementFromPoint(x, y);
      if (!inner || inner === hit) break;
      hit = inner;
    }
    for (let node = hit; node; node = node.parentElement || node.getRootNode().host) {
      if (node.localName === 'dialog' && node.matches(':modal')) return node;
    }
    return null;
  }

  class PillPlacement {
    // onTap: called for a press that was no drag. A placement without one stays put.
    constructor(shadow, pill, onTap = null) {
      const style = document.createElement('style');
      style.textContent = CSS;
      shadow.appendChild(style);
      this.area = document.createElement('div');
      this.area.className = 'pill-area';
      this.area.hidden = true;
      this.dock = document.createElement('div');
      this.dock.className = 'pill-dock';
      this.dock.appendChild(pill);
      this.area.appendChild(this.dock);
      shadow.appendChild(this.area);
      this.drag = null;
      this.snap = null;
      if (onTap) {
        this.preview = document.createElement('div');
        this.preview.className = 'pill-preview';
        this.preview.hidden = true;
        this.area.insertBefore(this.preview, this.dock);
        this.dock.classList.add('draggable');
        this.updateHitTesting();
        this.dock.addEventListener('click', event => event.stopPropagation());
        this.dock.addEventListener('pointerdown', event => this.start(event));
        this.dock.addEventListener('pointermove', event => this.move(event));
        this.dock.addEventListener('pointerup', event => {
          if (!event.isTrusted || this.drag?.id !== event.pointerId) return;
          event.stopPropagation();
          this.move(event);
          const tapped = !this.drag.active;
          this.finish(true);
          if (tapped) onTap();
        });
        for (const type of ['pointercancel', 'lostpointercapture']) {
          this.dock.addEventListener(type, event => {
            if (this.drag?.id === event.pointerId) this.finish(false);
          });
        }
      }
      this.host = shadow.host;
      this.modal = null;
      this.reaching = setInterval(() => this.reach(), REACH_MS);
      placements.add(this);
      observer.observe(this.area);
      observer.observe(this.dock);
      this.unsubscribe = preference.subscribe(position => {
        if (!this.drag) this.place(position);
      });
    }

    // A page's modal dialog makes everything outside it dead to the mouse, and
    // paints over it: Stop could not be pressed. So while one is open the pill's
    // host lives in it. moveBefore keeps the frames in the pill as they are;
    // before Chrome 133 they load again and connect again.
    reach() {
      const host = this.host;
      if (this.drag || window.__fsbPagePointerInputs > 0 || (!host.isConnected && !this.modal)) return;
      const { left, top, width, height } = this.dock.getBoundingClientRect();
      let modal = width && height ? modalAt(left + width / 2, top + height / 2) : null;
      if (!modal && this.modal?.isConnected && this.modal.matches(':modal') && host.isConnected) modal = this.modal;
      if (modal === this.modal && host.isConnected) return;
      this.modal = modal;
      const home = modal || document.documentElement;
      try { home.moveBefore(host, null); } catch (_error) { home.appendChild(host); }
      if (!host.hasAttribute('popover')) return;
      try { host.hidePopover(); } catch (_error) { /* the move closed it */ }
      try { host.showPopover(); } catch (_error) { /* the z-index stands in */ }
    }

    place(position, from) {
      if (!from && this.position === position) return;
      const previous = from || (this.position && this.dock.getBoundingClientRect());
      this.snap?.cancel();
      this.snap = null;
      this.position = position;
      const [edge, side] = position.split('-');
      if (edge === 'top') this.dock.style.removeProperty('--pill-lift');
      this.dock.setAttribute('data-edge', edge);
      this.dock.setAttribute('data-side', side);
      this.area.hidden = false;
      this.refresh();
      if (previous?.width && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        const rect = this.dock.getBoundingClientRect();
        const dx = previous.left - rect.left;
        const dy = previous.top - rect.top;
        if (dx || dy) {
          this.snap = this.dock.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }],
            { duration: 200, easing: 'ease-out' });
        }
      }
    }

    refresh() {
      if (!this.position || !this.area.isConnected) return;
      const dragging = this.drag?.active;
      if (!dragging && this.position.startsWith('top-')) return;
      const area = this.area.getBoundingClientRect();
      const viewportCenter = document.documentElement.clientWidth / 2;
      const { width, height } = this.dock.getBoundingClientRect();
      const occupied = Array.from(obstacles.values(), el => el.getBoundingClientRect());
      if (!dragging) {
        const { lift } = slot(this.position, area, width, height, occupied, viewportCenter);
        this.dock.style.setProperty('--pill-lift', lift + 'px');
        return;
      }
      const drag = this.drag;
      const x = clamp(drag.clientX - Math.min(drag.offsetX, width) - area.left, area.width - width);
      const y = clamp(drag.clientY - Math.min(drag.offsetY, height) - area.top, area.height - height);
      this.dock.style.setProperty('--drag-x', x + 'px');
      this.dock.style.setProperty('--drag-y', y + 'px');
      let distance = Infinity;
      for (const position of preference.positions) {
        const target = slot(position, area, width, height, occupied, viewportCenter);
        const delta = Math.hypot(target.x - x, target.y - y);
        if (delta >= distance) continue;
        drag.target = position;
        drag.targetRect = target;
        distance = delta;
      }
      Object.assign(this.preview.style, {
        left: drag.targetRect.x + 'px', top: drag.targetRect.y + 'px', width: width + 'px', height: height + 'px'
      });
    }

    updateHitTesting() {
      if (window.__fsbPagePointerInputs > 0) this.dock.style.setProperty('--fsb-pill-hit', 'none');
      else this.dock.style.removeProperty('--fsb-pill-hit');
    }

    start(event) {
      if (!event.isTrusted || !event.isPrimary || event.button !== 0 || this.drag || event.target.closest('.hu-part')) return;
      const rect = this.dock.getBoundingClientRect();
      this.dock.setPointerCapture(event.pointerId);
      const events = new AbortController();
      this.drag = { id: event.pointerId, startX: event.clientX, startY: event.clientY,
        offsetX: event.clientX - rect.left, offsetY: event.clientY - rect.top, events, active: false };
      window.addEventListener('keydown', key => {
        if (key.key !== 'Escape') return;
        key.preventDefault();
        key.stopImmediatePropagation();
        this.finish(false);
      }, { capture: true, signal: events.signal });
      window.addEventListener('blur', () => this.finish(false), { signal: events.signal });
      event.preventDefault();
      event.stopPropagation();
    }

    move(event) {
      const drag = this.drag;
      if (!event.isTrusted || !drag || drag.id !== event.pointerId) return;
      if (!drag.active) {
        if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 6) return;
        drag.active = true;
        this.snap?.cancel();
        this.dock.classList.add('dragging');
        this.preview.style.color = getComputedStyle(this.dock.firstElementChild).getPropertyValue('--c1');
        this.preview.hidden = false;
      }
      drag.clientX = event.clientX;
      drag.clientY = event.clientY;
      this.refresh();
      event.stopPropagation();
    }

    finish(commit) {
      const drag = this.drag;
      if (!drag) return;
      const from = drag.active && this.dock.getBoundingClientRect();
      this.drag = null;
      drag.events.abort();
      if (this.dock.hasPointerCapture(drag.id)) this.dock.releasePointerCapture(drag.id);
      this.preview.hidden = true;
      this.dock.classList.remove('dragging');
      this.dock.style.removeProperty('--drag-x');
      this.dock.style.removeProperty('--drag-y');
      const next = commit && drag.active ? drag.target : preference.current;
      this.place(next, from);
      if (commit && drag.active) preference.save(next).catch(() => this.place(preference.current));
    }

    destroy() {
      clearInterval(this.reaching);
      this.finish(false);
      this.snap?.cancel();
      this.unsubscribe();
      placements.delete(this);
      observer.unobserve(this.area);
      observer.unobserve(this.dock);
    }
  }
  FSB.PillPlacement = PillPlacement;
  FSB.setPillObstacle = setObstacle;
})();
