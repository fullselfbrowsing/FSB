// ============================================================================
// HEADS UP - the autopilot's bar on the page (FSB.headsUp): its round buttons
// around the status pill, the text box in the pill, and the card above it.
// ============================================================================
// The service worker keeps the state (utils/heads-up-controller.js) and sends
// it here as { action: 'headsUp', state } (messaging.js). This script draws it
// on the pill of visual-feedback.js and reports what the user pressed.
//
// Everything the user types or reads is in two extension frames
// (ui/heads-up.html), because a page hears each key typed in its own document,
// shadow roots included (design-system/decisions/0009). A frame proves itself
// to the worker with a token this script asks for and hands over, on a private
// message port, to the extension's own origin. Over that port come only its
// height, whether the box holds text, and focus.
//
// The page cannot press the buttons: the pill's shadow root is closed, and a
// click the page makes up (isTrusted false) is ignored. While FSB clicks the
// page, none of this takes the pointer (--fsb-pill-hit, pill-placement.js).
// Depends on init.js, visual-feedback.js and the optional ui-locale.js.

(function () {
  if (window.__FSB_SKIP_INIT__) return;
  const FSB = window.FSB;
  if (!FSB || FSB.headsUp || window !== window.top) return;

  function ov(key, english, subs) {
    const locale = globalThis.fsbUiLocale;
    return locale && typeof locale.text === 'function' ? locale.text(key, english, subs) : english;
  }

  const REFOCUS_AFTER_MS = 320; // after a click by the run, once the page has answered it
  const STOPPED_MS = 3000;
  const MAX_HELLOS = 10;
  const FRAME_LATE_MS = 3000;   // a frame that says nothing for this long cannot run here
  const CARD_WIDTH = 320;
  const CARD_WIDE = 480;

  // 24 unit outlines, drawn 18px with a stroke of 2. The panel, clock and stop
  // shapes are the redesign's own; the page has no icon font to use.
  const ICONS = {
    panel: '<path d="M21 5h-7M10 5H3M21 12h-9M8 12H3M21 19h-5M12 19H3M14 3v4M8 10v4M16 17v4"></path>',
    history: '<path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1"></path><path d="M3.5 4.5v4.2h4.2"></path><path d="M12 7.5V12l3 2"></path>',
    send: '<path d="M12 19V5M5 12l7-7 7 7"></path>',
    steer: '<path d="M4 4v7a4 4 0 0 0 4 4h12"></path><path d="M15 10l5 5-5 5"></path>',
    stop: '<rect class="solid" x="7" y="7" width="10" height="10" rx="2"></rect>'
  };

  const CSS = `
    .hu-part { pointer-events: none; }
    .pl-host { z-index: 1; }   /* the buttons slide out from behind the pill */
    .hu-orb {
      position: absolute; bottom: 0; display: flex; align-items: center; justify-content: center;
      width: 44px; height: 44px; margin: 0; padding: 0; border: 0; border-radius: 50%;
      background: #000000; color: #ffffff; cursor: pointer;
      box-shadow: 0 8px 32px rgba(0, 0, 0, 0.4), 0 0 0 1px rgba(255, 140, 0, 0.6);
      opacity: 0; visibility: hidden; transform: translateX(var(--from, 0)) scale(0.3); filter: blur(6px);
      transition: opacity 0.22s ease-in, transform 0.3s cubic-bezier(0.5, 0, 0.9, 0.5), filter 0.22s ease-in, visibility 0s linear 0.3s, background 0.2s ease, color 0.2s ease;
    }
    .hu-orb.out {
      opacity: 1; visibility: inherit; transform: none; filter: none; pointer-events: var(--fsb-pill-hit, auto);
      transition: opacity 0.2s ease 0.3s, transform 0.42s cubic-bezier(0.3, 1.5, 0.5, 1) 0.3s, filter 0.2s ease 0.3s, visibility 0s, background 0.2s ease, color 0.2s ease;
    }
    .hu-orb.out.far { transition-delay: 0.4s, 0.4s, 0.4s, 0s, 0s, 0s; }
    .hu-orb.go { background: #ff8c00; color: #0b0b0d; }
    .hu-orb[aria-disabled="true"] { cursor: default; }
    .hu-orb:focus-visible { outline: 2px solid #ffb45c; outline-offset: 2px; }
    .hu-orb svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
    .hu-orb svg .solid { fill: currentColor; stroke: none; }

    /* The card is above the pill and its shadow below: the browser counts even
       the pill's soft shadow as covering a card, whose approve buttons then
       never wake (ui/heads-up.js). */
    .hu-card { z-index: 2; overflow: hidden; background: #000000; box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.22); }
    .hu-shade { box-shadow: 0 8px 32px rgba(0, 0, 0, 0.4); }
    .hu-card, .hu-shade {
      position: absolute; bottom: calc(100% + 8px); left: 50%; translate: -50% 0; border-radius: 18px;
      width: min(var(--hu-card-width, ${CARD_WIDTH}px), 100cqw);
      height: var(--hu-card-height, 0px);
      max-height: calc(100dvh - var(--pill-top) - var(--pill-bottom) - var(--pill-lift) - var(--pill-height, 44px) - 8px);
      opacity: 0; visibility: hidden; transform: translateY(8px) scale(0.96); transform-origin: 50% 100%; filter: blur(4px);
      transition: opacity 0.2s ease-in, transform 0.26s ease-in, filter 0.2s ease-in, visibility 0s linear 0.26s;
    }
    .hu-card.show { pointer-events: var(--fsb-pill-hit, auto); }
    .hu-card.show, .hu-shade.show {
      opacity: 1; visibility: inherit; transform: none; filter: none;
      transition: opacity 0.24s ease, transform 0.46s cubic-bezier(0.5, 0, 0.15, 1.22), filter 0.24s ease, visibility 0s;
    }
    .hu-card iframe { display: block; width: 100%; height: 100%; border: 0; background: transparent; color-scheme: dark; }
    .pill-dock[data-edge="top"] :is(.hu-card, .hu-shade) { top: calc(100% + 8px); bottom: auto; transform-origin: 50% 0; }
    .pill-dock[data-edge="top"] :is(.hu-card, .hu-shade):not(.show) { transform: translateY(-8px) scale(0.96); }
    .pill-dock[data-side="left"] :is(.hu-card, .hu-shade) { left: 0; translate: none; }
    .pill-dock[data-side="right"] :is(.hu-card, .hu-shade) { left: auto; right: 0; translate: none; }

    @media (prefers-reduced-motion: reduce) {
      .hu-orb, .hu-orb.out, .hu-card, .hu-card.show, .hu-shade, .hu-shade.show { transition: none; }
    }
  `;

  const EMPTY = { open: null, field: false, locked: false, running: false, own: false, steerable: false, card: false, list: false, waits: false, result: null, glow: null, behind: false, voice: null, unlocked: false, canAsk: true };
  let state = EMPTY;
  let parts = null;          // what is drawn on the current pill
  let shownEnd = '';         // the result the pill already shows
  let shownIdle = '';        // or 'listening' or 'closed', the lines of voice mode with nothing at work
  let stopTimer = null;      // "Task stopped" has the line, and then makes room for them
  let hasText = false;
  let cardReady = false;     // the card's frame has drawn what it holds
  let fieldFocused = false;
  let steered = false;       // the user has been in the steer box, which gets its focus back
  let wantsFocus = false;    // the box opened and does not have the keyboard yet
  let focusTimer = null;

  const alive = () => { try { return !!chrome.runtime?.id; } catch (_error) { return false; } };

  // The worker answers each with a new state; nothing here changes ahead of it.
  function tell(what, extra) {
    if (!alive()) { drop(); return Promise.resolve(null); }
    return chrome.runtime.sendMessage(Object.assign({ action: 'headsUp', do: what }, extra)).catch(() => null);
  }

  // ---- the frames -----------------------------------------------------------

  // The extension's own origin, as the browser writes a frame's. Safari gives
  // runtime.getURL() a host in capitals and a frame's origin one in small
  // letters, so the address is parsed, as content/vault-pill.js does, and a
  // browser that names no origin for it gets the host in small letters.
  function frameOrigin(page) {
    let origin = '';
    try { origin = new URL(page).origin; } catch (_error) { origin = ''; }
    if (origin && origin !== 'null') return origin;
    const [scheme, rest] = page.split('://');
    return scheme + '://' + String(rest || '').split('/')[0].toLowerCase();
  }

  function makeFrame(role, label) {
    const page = chrome.runtime.getURL('ui/heads-up.html');
    const origin = frameOrigin(page);
    const node = document.createElement('iframe');
    const frame = { role, node, port: null, hellos: 0 };
    node.title = label;
    node.src = page;
    frame.hello = async () => {
      if (frame.hellos >= MAX_HELLOS) return;
      frame.hellos += 1;
      const reply = await tell('token', { role });
      if (!reply?.token || !node.contentWindow) return;
      const channel = new MessageChannel();
      frame.port?.close();
      frame.port = channel.port1;
      frame.port.onmessage = (event) => fromFrame(frame, event.data || {});
      node.contentWindow.postMessage({ fsbHeadsUp: 'hello', role, token: reply.token }, origin, [channel.port2]);
      if (role === 'field' && wantsFocus) focusField();
    };
    node.addEventListener('load', frame.hello);
    frame.origin = origin;
    // A sandboxed page sandboxes its frames too: no text box, so the worker
    // opens the control panel instead.
    if (role === 'field') setTimeout(() => {
      if (!frame.up && parts?.field === frame && state.open === 'ask') tell('blocked');
    }, FRAME_LATE_MS);
    return frame;
  }

  // A frame that lost its token, after the extension restarted, asks for another.
  window.addEventListener('message', (event) => {
    if (event.data?.fsbHeadsUp !== 'again' || !parts) return;
    for (const frame of [parts.field, parts.card]) {
      if (frame && event.source === frame.node.contentWindow && String(event.origin).toLowerCase() === frame.origin.toLowerCase()) frame.hello();
    }
  });

  function fromFrame(frame, message) {
    if (!parts || (frame !== parts.field && frame !== parts.card)) return;
    frame.up = true;
    if (message.type === 'size') {
      const height = Math.max(0, Math.min(4000, Math.round(Number(message.height) || 0)));
      if (frame.role === 'field') return FSB.progressOverlay.setFieldHeight(height);
      for (const node of [parts.cardBox, parts.shade]) {
        node.style.setProperty('--hu-card-height', height + 'px');
        node.style.setProperty('--hu-card-width', (message.wide === true ? CARD_WIDE : CARD_WIDTH) + 'px');
      }
      cardReady = height > 0;
      drawCard();
    } else if (frame.role !== 'field') {
      return undefined;
    } else if (message.type === 'text') {
      hasText = message.has === true;
      drawOrbs();
    } else if (message.type === 'focus') {
      fieldFocused = message.on === true;
      if (fieldFocused) wantsFocus = false;
      if (fieldFocused && state.open === 'steer') steered = true;
      parts.pill.classList.toggle('typing', fieldFocused);
      if (!fieldFocused) setTimeout(closeIfInPageFrame, 0);
    }
    return undefined;
  }

  // A click inside a frame of the page reaches this document only as a blur.
  function closeIfInPageFrame() {
    if (!state.open || fieldFocused || window.__fsbPagePointerInputs > 0 || !document.hasFocus()) return;
    const inside = document.activeElement;
    if (inside && inside.tagName === 'IFRAME') tell('close');
  }

  // At once, not when the box has finished opening: people type as soon as they
  // see it, and until then their keys go to the page. No scrolling, which would
  // move the pill's own contents while it grows.
  function focusField() {
    if (!parts?.field || !state.field || !state.open) return;
    parts.field.node.focus({ preventScroll: true });
    parts.field.port?.postMessage({ type: 'focus' });
  }

  // ---- the parts on the pill --------------------------------------------------

  function orb(name, icon, onPress) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'hu-part hu-orb hu-' + name;
    button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + ICONS[icon] + '</svg>';
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      if (event.isTrusted) onPress();
    });
    return button;
  }

  function build() {
    const overlay = FSB.progressOverlay;
    if (parts && parts.host === overlay.host) return;
    forget();
    if (!overlay.host || !overlay.placement) return;
    const style = document.createElement('style');
    style.textContent = CSS;
    overlay.shadow.appendChild(style);
    parts = { host: overlay.host, pill: overlay.container, dock: overlay.placement.dock, field: null, card: null };
    parts.orbs = {
      panel: orb('panel', 'panel', () => tell('panel')),
      history: orb('history', 'history', () => tell('history')),
      send: orb('send', 'send', () => { if (hasText && !state.locked) parts.field?.port?.postMessage({ type: 'submit' }); }),
      stop: orb('stop', 'stop', () => tell('stop'))
    };
    parts.cardBox = document.createElement('div');
    parts.cardBox.className = 'hu-part hu-card';
    parts.shade = document.createElement('div');
    parts.shade.className = 'hu-part hu-shade';
    parts.dock.append(...Object.values(parts.orbs), parts.shade, parts.cardBox);
  }

  function forget() {
    parts?.field?.port?.close();
    parts?.card?.port?.close();
    parts = null;
    shownEnd = '';
    shownIdle = '';
    hasText = false;
    cardReady = false;
    fieldFocused = false;
    steered = false;
    wantsFocus = false;
  }

  // Beside the pill at the bottom or top centre: panel and history on the left,
  // send and stop on the right. In a corner all of them go on its inner side.
  function drawOrbs() {
    if (!parts) return;
    const box = state.open === 'ask' || (state.open === 'steer' && state.field);
    const shown = {
      send: box,
      stop: state.open === 'steer',
      history: !!state.open && state.canAsk,
      panel: !!state.open
    };
    const steer = state.open === 'steer';
    const side = parts.dock.getAttribute('data-side') || 'center';
    const rows = side === 'center'
      ? { after: ['send', 'stop'], before: ['history', 'panel'] }
      : { [side === 'left' ? 'after' : 'before']: ['send', 'stop', 'history', 'panel'] };
    for (const [where, names] of Object.entries(rows)) {
      let step = 0;
      for (const name of names) {
        const button = parts.orbs[name];
        if (shown[name]) {
          const edge = 'calc(100% + ' + (8 + step * 52) + 'px)';
          button.style.left = where === 'after' ? edge : 'auto';
          button.style.right = where === 'before' ? edge : 'auto';
          button.style.setProperty('--from', (where === 'after' ? -1 : 1) * (40 + step * 52) + 'px');
          button.classList.toggle('far', step > 0);
          step += 1;
        }
        button.classList.toggle('out', !!shown[name]);
        button.tabIndex = shown[name] ? 0 : -1;
      }
    }
    // Beside a pill that stays closed, Stop sits at its middle.
    for (const button of Object.values(parts.orbs)) button.style.bottom = box ? '' : 'calc(50% - 22px)';
    const send = parts.orbs.send;
    const icon = steer ? 'steer' : 'send';
    if (send.dataset.icon !== icon) {
      send.dataset.icon = icon;
      send.firstElementChild.innerHTML = ICONS[icon];
    }
    const ready = hasText && !state.locked;
    send.classList.toggle('go', ready);
    send.setAttribute('aria-disabled', ready ? 'false' : 'true');
    send.setAttribute('aria-label', steer ? ov('headsup_steer', 'Steer the autopilot') : ov('headsup_send', 'Send task'));
    parts.orbs.stop.setAttribute('aria-label', ov('headsup_stop', 'Stop the autopilot'));
    parts.orbs.history.setAttribute('aria-label', ov('headsup_history', 'Conversation history'));
    parts.orbs.history.setAttribute('aria-expanded', state.list ? 'true' : 'false');
    parts.orbs.panel.setAttribute('aria-label', ov('headsup_panel', 'Open the control panel'));
  }

  function drawCard() {
    if (!parts) return;
    if (state.card && !parts.card) {
      parts.card = makeFrame('card', ov('headsup_card', 'FSB answer'));
      parts.cardBox.append(parts.card.node);
    }
    for (const node of [parts.cardBox, parts.shade]) node.classList.toggle('show', state.card && cardReady);
  }

  function drawField() {
    if (!parts || !state.field || parts.field) return;
    parts.field = makeFrame('field', ov('headsup_field', 'Task for the autopilot'));
    parts.pill.querySelector('.pl-field').append(parts.field.node);
  }

  // ---- the worker's state -------------------------------------------------------

  /** What the tab's icon says (tab-glow.js). It leaves the pill alone, which may be another agent's. */
  function mark({ glow, behind, id }) {
    if (FSB.tabGlow) FSB.tabGlow.set(glow, id, behind);
  }

  /** Draws a state. False when this page has no room for the bar at all. */
  function apply(next) {
    const was = state;
    state = Object.assign({}, EMPTY, next);
    // The tab's icon says so while the user is on another tab. A state drawn
    // again leaves it: mark() may have told it more since.
    if (next !== was) mark({ glow: state.glow, behind: state.behind, id: state.result ? state.result.id : '' });
    const pill = FSB.progressOverlay;
    const end = state.result ? state.result.id + '/' + state.result.tone : '';
    const stopped = state.result?.tone === 'stopped';
    // Nothing left to say: the pill goes, unless a run of another agent holds it.
    const live = FSB.overlayState && FSB.overlayState.lifecycle === 'running';
    const leaves = !state.open && !state.card && !end && !state.running && !live && !state.voice;
    // What voice mode says itself: that it listens, with nothing else to say, or that it has ended.
    const idle = !state.voice || state.running || live ? ''
      : state.voice === 'closed' ? 'closed' : end || state.waits || stopTimer ? '' : 'listening';
    pill.pin(!!state.open || !!state.card || (!!end && !stopped) || !!state.voice);
    if (state.open || state.card || end || state.voice) {
      if (!pill.host) pill.create(!!state.open || !!state.card);
      else pill.stay();
    }
    pill.setVoice(state.voice === 'closed' ? null : state.voice);
    pill.setUnlocked(state.unlocked === true);
    build();
    if (parts) {
      // The next run opens on the pill that shows how the last one ended.
      if (state.running && !was.running) { shownEnd = ''; pill.reset(); }
      if (idle && idle !== shownIdle) {
        shownEnd = '';
        pill.showEnd(idle);
      }
      shownIdle = idle;
      // The worker names a stop once, and then sends a state whenever somebody speaks, heard or
      // not: "Task stopped" stands its time all the same, unless there is something else to say.
      if (end || idle || state.running || state.waits || live || !state.voice) {
        clearTimeout(stopTimer);
        stopTimer = null;
      }
      if (stopped && state.voice) stopTimer = setTimeout(() => { stopTimer = null; apply(state); }, STOPPED_MS);
      if (end && !idle && end !== shownEnd) {
        shownEnd = end;
        pill.showEnd(state.result.tone === 'failed' ? 'error' : state.result.tone, state.result.ms);
      }
      if (stopped) state.result = null;   // shown once
      if (state.waits && !was.waits && !live) pill.showEnd('waiting');
      if (state.open && !was.open) pill.show();
      drawField();
      if (!leaves) pill.setBar(state.open === 'ask' ? 'ask' : state.open === 'steer' && state.field ? 'steer' : null);
      if (!state.card) cardReady = false;
      drawCard();
      drawOrbs();
      if (state.open !== was.open) {
        steered = fieldFocused && state.open === 'steer';   // a task can start over a box the user is in
        wantsFocus = !!(state.open && state.field);
        if (wantsFocus) focusField();
      }
      if (leaves) pill.dismiss();
      // A frame whose worker went to sleep connects again for what changed.
      for (const frame of [parts.field, parts.card]) frame?.port?.postMessage({ type: 'wake' });
    }
    return !!parts || !(state.open || state.card);
  }

  // The extension was reloaded or removed: nothing here can reach it any more.
  function drop() {
    FSB.progressOverlay.pin(false);
    FSB.progressOverlay.destroy();
    forget();
    state = EMPTY;
  }

  // ---- closing from the page ------------------------------------------------------

  window.addEventListener('pointerdown', (event) => {
    if (!state.open || !event.isTrusted || window.__fsbPagePointerInputs > 0) return;
    if (event.target !== FSB.progressOverlay.host) tell('close');
  }, { capture: true, passive: true });

  window.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !event.isTrusted || !state.open || !parts) return;
    if (document.activeElement !== parts.host) return;   // the page's own Escape
    event.preventDefault();
    event.stopImmediatePropagation();
    tell(state.list ? 'history' : 'close');
  }, { capture: true });

  // A page that comes back from the browser's cache asks what it missed.
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) tell('state').then((reply) => { if (reply?.ok) apply(reply.state); });
  });

  globalThis.FsbPillPosition?.subscribe(() => setTimeout(drawOrbs, 0));
  globalThis.fsbUiLocale?.onChange?.(drawOrbs);

  FSB.headsUp = {
    apply,
    mark,
    /** A press on the pill: it opens into the bar, or closes again. */
    tap() { tell(state.open ? 'close' : 'open'); },
    /** visual-feedback.js made a new pill: the bar goes on it. */
    pillCreated() {
      if (state !== EMPTY && (!parts || parts.host !== FSB.progressOverlay.host)) apply(state);
    },
    /** Another agent starts work in this tab: its pill takes the place of an old answer. */
    yield(overlayState) {
      if (state.running || overlayState?.lifecycle !== 'running') return;
      if (state.waits || shownIdle) {   // the question stays; the line on the pill is the agent's now
        state = Object.assign({}, state, { waits: false });
        shownIdle = '';
        FSB.progressOverlay.reset();
      }
      if (!state.result) return;
      state = Object.assign({}, state, { result: null, card: false });
      shownEnd = '';
      cardReady = false;
      FSB.progressOverlay.pin(!!state.open);
      FSB.progressOverlay.reset();
      drawCard();
      tell('close-card');
    },
    /** After a click by the run: back to the steer box, if the user was in it. */
    refocus() {
      if (state.open !== 'steer' || !steered || fieldFocused) return;
      clearTimeout(focusTimer);
      focusTimer = setTimeout(focusField, REFOCUS_AFTER_MS);
    },
    /** Whether the bar or an answer keeps the pill up while the worker sleeps. */
    up() { return alive() && (!!state.open || !!state.card || !!state.result || !!state.voice); }
  };
})();
