// ============================================================================
// VISUAL FEEDBACK - Progress Overlay, Viewport Glow,
//                   Action Glow Overlay, Element Inspector
// ============================================================================
// Extracted from content.js lines 895-2129
// Depends on: init.js (FSB namespace, logger), utils.js (isFsbElement, getClassName),
//             selectors.js (generateSelectors)

(function() {
  if (window.__FSB_SKIP_INIT__) return;
  const FSB = window.FSB;
  const logger = FSB.logger;

  function ov(key, english, subs) {
    var locale = globalThis.fsbUiLocale;
    if (locale && typeof locale.text === 'function') return locale.text(key, english, subs);
    if (!subs || typeof english !== 'string') return english;
    return english.replace(/\$([A-Za-z0-9_]+)\$/g, function (all, name) {
      var value = subs[name] != null ? subs[name] : subs[name.toLowerCase()];
      return value == null ? all : String(value);
    });
  }

  // Labels the service worker builds in English (utils/overlay-state.js and the
  // agent loop fallbacks). Only exact matches are translated; task titles, model
  // summaries and AI status text are shown as sent.
  var OVERLAY_LABELS = {
    'Analyzing': 'entry_phase_analyzing', 'Planning': 'entry_planning', 'Acting': 'entry_phase_acting',
    'Recovering': 'entry_phase_recovering', 'Writing': 'entry_phase_writing',
    'Switching Tabs': 'entry_phase_switching', 'Calling API': 'entry_phase_calling',
    'Watching a trigger': 'entry_phase_watching', 'Complete': 'entry_phase_complete',
    'Error': 'shell_error_status', 'Done': 'entry_done_pill', 'Partial': 'entry_phase_partial',
    'Working': 'shell_working', 'Waiting': 'entry_phase_waiting', 'Searching': 'entry_phase_searching',
    'Task completed': 'copy_71fea45d26', 'Task partially completed': 'copy_0d3875c352',
    'Task ended with an error': 'entry_detail_error', 'Task stopped': 'entry_detail_stopped',
    'Reviewing page state': 'entry_detail_reviewing', 'Planning next step': 'entry_detail_planning',
    'Planning next browser step': 'entry_detail_planning_browser',
    'Performing browser action': 'entry_detail_acting',
    'Recovering from interruption': 'entry_detail_recovering', 'Updating page': 'entry_detail_updating',
    'Switching to another tab': 'entry_detail_switching', 'Watching DOM for change': 'entry_detail_watching',
    'Ready to begin': 'entry_detail_ready', 'Calling model': 'entry_detail_calling_model',
    'Dispatching tool': 'entry_detail_dispatching', 'Scheduling next step': 'entry_detail_scheduling',
    'Reading the page': 'headsup_status_reading', 'Got it': 'headsup_status_adjusting',
    'Queued for when this task ends': 'headsup_status_queued', 'Waiting while you type': 'headsup_status_typing',
    'Listening': 'headsup_voice_on', 'The mic is off after 5 minutes of quiet': 'headsup_voice_quiet',
    'Starting agent': 'shell_starting_agent', 'Checking local agent service': 'shell_checking_local',
    'Stopping automation': 'shell_stopping_plain', 'Stop is not confirmed. Press Stop again.': 'headsup_stop_unsure'
  };
  // What FSB took from a spoken sentence, in the model's words (utils/heads-up-controller.js say).
  // Lines with the user's words have the class `words`: a recording leaves them out (page-recorder.js).
  var TOOK = /^Got it\. (.+)$/;
  // The lines that say what became of a sentence (utils/heads-up-controller.js TAKEN, QUEUED).
  var ANSWERED = /^(?:Got it(?:\.|$)|Queued for when this task ends$)/;
  // Active phases arrive as "Acting…"; translate the label and keep the ellipsis.
  function overlayLabel(english) {
    if (typeof english !== 'string' || !english) return english;
    var took = OVERLAY_LABELS[english] ? null : TOOK.exec(english);
    if (took) return ov('headsup_status_took', 'Got it. $WHAT$', { what: took[1] });
    var ellipsis = english.slice(-1) === '…';
    var base = ellipsis ? english.slice(0, -1) : english;
    if (!Object.prototype.hasOwnProperty.call(OVERLAY_LABELS, base)) return english;
    return ov(OVERLAY_LABELS[base], base) + (ellipsis ? '…' : '');
  }

  // Overlay frames keep their left-to-right geometry, which follows the corner
  // the pill is docked to. Text lines carry their own direction: FSB's copy
  // reads in the interface language's direction, and text shown as sent
  // (task titles, model summaries) takes the direction of its own script.
  function localeDir() {
    var locale = globalThis.fsbUiLocale;
    return locale && typeof locale.direction === 'function' ? locale.direction() : 'ltr';
  }

  // The English each label was written from, so a language change can redraw
  // the pill, detail and log lines without waiting for the next progress write.
  var labelSources = new WeakMap();
  function writeLabel(el, english) {
    if (!el) return;
    var shown = overlayLabel(english);
    el.textContent = shown;
    var base = typeof english === 'string' && english.slice(-1) === '…' ? english.slice(0, -1) : english;
    el.setAttribute('dir', Object.prototype.hasOwnProperty.call(OVERLAY_LABELS, base) ? localeDir() : 'auto');
    labelSources.set(el, { english: english, shown: shown });
  }
  // False when the label was not written by writeLabel() or was replaced since.
  function rewriteLabel(el) {
    var source = el ? labelSources.get(el) : null;
    if (!source || el.textContent !== source.shown) return false;
    writeLabel(el, source.english);
    return true;
  }

  // Counters and lines drawn from a catalog template keep the template and its
  // subs, so a language change can redraw them before the next update. attr
  // names an attribute; text is written when it is omitted.
  var keyedSources = new WeakMap();
  function writeKeyed(el, key, english, subs, attr) {
    if (!el) return;
    var shown = ov(key, english, subs);
    if (attr) el.setAttribute(attr, shown);
    else {
      el.textContent = shown;
      el.setAttribute('dir', localeDir());
    }
    var sources = keyedSources.get(el) || {};
    sources[attr || ''] = { key: key, english: english, subs: subs, shown: shown };
    keyedSources.set(el, sources);
  }
  // Leaves any value that other code has replaced since it was written.
  function rewriteKeyed(el) {
    var sources = el ? keyedSources.get(el) : null;
    if (!sources) return;
    Object.keys(sources).forEach(function (attr) {
      var source = sources[attr];
      var current = attr ? el.getAttribute(attr) : el.textContent;
      if (current === source.shown) writeKeyed(el, source.key, source.english, source.subs, attr);
    });
  }

  var chromeRoots = [];
  function ownedText(current, key, english) {
    if (current === english) return true;
    var locale = globalThis.fsbUiLocale;
    return !!(locale && typeof locale.isMessage === 'function' && locale.isMessage(key, current));
  }
  function refreshOwnedChrome(root) {
    if (!root || typeof root.querySelector !== 'function') return;
    var locale = globalThis.fsbUiLocale;
    if (locale && typeof locale.current === 'function' && typeof root.setAttribute === 'function') root.setAttribute('lang', locale.current());
    rewriteKeyed(root.querySelector('.pl-open'));
    rewriteKeyed(root.querySelector('.pl-lvl'));
    rewriteKeyed(root.querySelector('.pl-unlocked'));
    // The pill's status line; the outgoing copy behind it is only ever animating out.
    rewriteLabel(root.querySelector('.pl-in'));
    ['.fsb-replay-speed', '.badge-watching', '.badge-fired'].forEach(function (selector) {
      rewriteKeyed(root.querySelector(selector));
    });
    if (root.getAttribute && ownedText(root.getAttribute('aria-label'), 'entry_replay_controls', 'Replay controls')) {
      root.setAttribute('aria-label', ov('entry_replay_controls', 'Replay controls'));
    }
    var pause = root.querySelector('.fsb-replay-toggle');
    if (pause && ownedText(pause.getAttribute('aria-label'), 'entry_pause_replay', 'Pause replay')) pause.setAttribute('aria-label', ov('entry_pause_replay', 'Pause replay'));
    else if (pause && ownedText(pause.getAttribute('aria-label'), 'entry_play_replay', 'Play replay')) pause.setAttribute('aria-label', ov('entry_play_replay', 'Play replay'));
    var scrubber = root.querySelector('.fsb-replay-scrubber');
    if (scrubber && ownedText(scrubber.getAttribute('aria-label'), 'entry_replay_position', 'Replay position, forward seek only')) {
      scrubber.setAttribute('aria-label', ov('entry_replay_position', 'Replay position, forward seek only'));
      scrubber.setAttribute('title', ov('entry_seek_forward', 'Seek forward through the replay'));
    }
  }
  function watchChrome(root) {
    // Overlays are rebuilt after destroy(), so drop roots that left the page.
    chromeRoots = chromeRoots.filter(function (r) { return r.isConnected; });
    chromeRoots.push(root);
    refreshOwnedChrome(root);
  }
  if (globalThis.fsbUiLocale && typeof fsbUiLocale.boot === 'function') {
    if (typeof fsbUiLocale.onChange === 'function') {
      fsbUiLocale.onChange(function () {
        chromeRoots.forEach(function (root) {
          refreshOwnedChrome(root);
          if (typeof fsbUiLocale.apply === 'function') fsbUiLocale.apply(root);
        });
      });
    }
    fsbUiLocale.boot().then(function () {
      chromeRoots.forEach(refreshOwnedChrome);
    });
  }

  // ============================================================================
  // VISUAL FEEDBACK - Progress Overlay
  // ============================================================================

  /**
   * promoteToTopLayer - Promote an element to the browser's top layer using the Popover API.
   *
   * The top layer renders ABOVE all z-index stacking contexts, solving the problem
   * where complex web apps (Google Docs, Sheets, etc.) create parent stacking contexts
   * that trap z-index resolution and cause page elements to render above our overlays.
   *
   * Uses popover="manual" which:
   * - Promotes element to the top layer (above ALL z-index)
   * - Does NOT make the rest of the page inert (unlike dialog.showModal())
   * - Does NOT light-dismiss (won't close on outside click)
   * - Allows multiple popovers simultaneously
   * - Works with Shadow DOM and CSS animations inside
   *
   * Falls back to z-index approach if the Popover API is not available.
   *
   * @param {HTMLElement} element - The element to promote
   * @returns {boolean} true if promoted to top layer, false if falling back to z-index
   */
  function promoteToTopLayer(element) {
    if (!element) return false;

    // Check if Popover API is supported
    if (typeof element.showPopover === 'function') {
      try {
        element.setAttribute('popover', 'manual');

        // The element must be connected to the document before showPopover()
        if (!element.isConnected) {
          document.documentElement.appendChild(element);
        }

        element.showPopover();
        raiseVaultPrompt();
        return true;
      } catch (e) {
        // Fallback: if popover fails for any reason, rely on z-index
        console.warn('[FSB] Top-layer promotion failed, falling back to z-index:', e.message);
        element.removeAttribute('popover');
        return false;
      }
    }

    return false;
  }

  // Puts a host that is in the top layer back as its last entry, above popovers
  // opened since.
  function raiseInTopLayer(host) {
    try { host.hidePopover(); } catch (e) { /* ignore */ }
    try { host.showPopover(); } catch (e) { /* ignore */ }
    raiseVaultPrompt();
  }

  // FSB's prompt for a login or a card (vault-pill.js) takes no input while
  // something covers it, and an overlay may come after it: open_tab does not
  // wait for its own, and a page that was navigated to gets one a moment after
  // it loaded. So whatever enters the top layer gives the prompt its place on
  // top back.
  function raiseVaultPrompt() {
    try { FSB.vaultPill?.raise(); } catch (e) { /* non-blocking */ }
  }

  /**
   * demoteFromTopLayer - Remove an element from the browser's top layer.
   *
   * Calls hidePopover() before removing the element from the DOM to
   * cleanly exit the top layer.
   *
   * @param {HTMLElement} element - The element to demote
   */
  function demoteFromTopLayer(element) {
    if (!element) return;

    if (typeof element.hidePopover === 'function' && element.hasAttribute('popover')) {
      try {
        element.hidePopover();
      } catch (e) {
        // Element may already be hidden or disconnected - safe to ignore
      }
    }
  }

  function markOverlayElement(element, role) {
    if (!element) return element;
    element.setAttribute('data-fsb-overlay', 'true');
    if (role !== 'progress-host') element.setAttribute('aria-hidden', 'true');
    if (role) {
      element.setAttribute('data-fsb-overlay-role', role);
    }
    return element;
  }

  /**
   * ProgressOverlay - the compact, dockable status pill.
   *
   * While FSB works it reads on two lines: the wordmark, the agent name and the
   * elapsed time on top, the status underneath. Between calls it folds to the
   * top line. A third row opens for a capability call, a blocked site, or the
   * agent id on hover. It never grows wider than PILL_MAX_W, and every size is
   * written in px so the browser can ease between shapes.
   *
   * The pill also plays the toolbar icon's current motion (sweep, orbit, ring
   * or breathe). The service worker sends that motion with its start time and
   * the pill works out its place in the cycle from the wall clock, so the icon
   * and the pill move together.
   *
   * Shadow DOM keeps the page's styles out. The host is promoted to the top
   * layer through the Popover API. A separate dock handles positioning and
   * dragging while the pill continues to render live status.
   */
  // Phase 229-01: minimum interval (ms) between visible status-text writes.
  // Rapid bursts of update() inside this window coalesce to the latest payload.
  const PROGRESS_TEXT_DEBOUNCE_MS = 400;
  // Phase 230: minimum dwell time (ms) — once text becomes visible, it must stay
  // for at least this long before a new payload can replace it. Stacks on top
  // of the 400ms debounce; the effective wait is max(debounce_remaining, dwell_remaining).
  // Bypassed for the first write of a session and for `lifecycle === 'final'`.
  const MIN_DISPLAY_DURATION_MS = 1200;

  const PILL_MAX_W = 248;
  const PILL_ROW_HEIGHT = 36;
  // The bar the pill opens into (content/heads-up.js): its width, the height of
  // the text box, and the room under the box while a run's status stays above it.
  const PILL_BAR_W = 320;
  const PILL_BAR_MIN_W = 180;
  const PILL_BAR_SIDES = 208;   // two 44px buttons and their gaps on each side
  const PILL_FIELD_HEIGHT = 44;
  const PILL_FIELD_GAPS = Object.freeze({ above: 2, below: 8 });
  // The toolbar icon's four motions and their periods in ms (utils/action-icon.js).
  // The service worker picks the winner (breathe, then ring, then orbit or sweep).
  const PILL_FORMS = Object.freeze({ sweep: 1200, orbit: 4000, ring: 1600, breathe: 2400 });
  // Spawn: the seed drops in, stretches into the top line, then opens the status.
  const PILL_SPAWN_BEATS = Object.freeze([240, 560]);
  // Exit, the spawn run backwards: fold the status, draw back to the seed, lift
  // away. The pill is removed at the last beat.
  const PILL_EXIT_BEATS = Object.freeze([300, 760, 1080]);
  const PILL_FOLD_AFTER_MS = 2600;
  const PILL_WATCH_FOLD_MS = 4000;
  const PILL_FINAL_HOLD_MS = 3000;
  const PILL_TONES = Object.freeze(['thinking', 'acting', 'watching', 'calling', 'guarded', 'waiting', 'done', 'error', 'partial', 'stopped']);
  const PILL_ENDED = Object.freeze({ done: true, error: true, partial: true, stopped: true });
  const PILL_END_LINES = Object.freeze({
    done: 'Done', error: 'Task ended with an error', partial: 'Task partially completed', stopped: 'Task stopped', waiting: 'Waiting',
    // Voice mode with nothing at work, and the moment after it ended by itself.
    listening: 'Listening', closed: 'The mic is off after 5 minutes of quiet'
  });
  const PILL_UNTIMED = Object.freeze({ waiting: true, listening: true, closed: true });
  const PILL_LEVEL_W = 26;      // five bars and the gap before the time
  const PILL_QUICK_EXIT_MS = 300;
  const PILL_ACTING_PHASES = Object.freeze({ acting: true, writing: true, switching_tab: true });
  const PILL_STATUS_FONT = "500 12.5px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
  // The platform monospace stack (design-system/decisions/0012). A shadow root
  // ignores font-face rules, so the pill uses fonts the system already has.
  const PILL_MONO = "'SF Mono', Monaco, 'Cascadia Code', 'Roboto Mono', Consolas, 'Courier New', monospace";

  // The wordmark as outlines: F from Poppins ExtraLight, S from Poppins Black
  // (both SIL Open Font License 1.1) and B the brand path. Drawn rather than set
  // in a font because a font-face rule inside a shadow root is ignored. Units
  // are 1/1000 em at 17px; the viewBox puts the baseline where the set text
  // sits in the 36px row.
  const PILL_WORDMARK_SVG = '<svg class="pl-wm" viewBox="0 -806 1591 1000" aria-hidden="true">' +
    '<path d="M444 -702V-664H127V-371H404V-333H127V0H82V-702Z"></path>' +
    '<path d="M489 -227H725Q730 -166 779 -166Q797 -166 809.5 -174.5Q822 -183 822 -201Q822 -226 795 -241.5Q768 -257 711 -277Q643 -301 598.5 -324Q554 -347 522 -391Q490 -435 491 -504Q491 -573 526.5 -621.5Q562 -670 623.5 -695Q685 -720 762 -720Q892 -720 968.5 -660Q1045 -600 1049 -491H810Q809 -521 795 -534Q781 -547 761 -547Q747 -547 738 -537.5Q729 -528 729 -511Q729 -487 755.5 -471.5Q782 -456 840 -434Q907 -409 950.5 -386Q994 -363 1026 -322Q1058 -281 1058 -219Q1058 -154 1026 -102.5Q994 -51 933 -22Q872 7 788 7Q661 7 578.5 -52.5Q496 -112 489 -227Z"></path>' +
    '<path d="M1095.8 -660.2L1359.9 -660.2C1478.7 -660.2 1557.9 -594.2 1557.9 -488.5C1557.9 -409.3 1505.1 -356.5 1425.9 -336.7C1518.3 -323.5 1571.1 -264.1 1571.1 -171.7C1571.1 -66 1491.9 0 1359.9 0L1095.8 0Z"></path>' +
    '</svg>';

  const PILL_CSS = `
      :host { all: initial; }
      *, *::before, *::after { box-sizing: border-box; }

      @keyframes plPop { from { opacity: 0; transform: translateY(var(--pill-enter-y)) scale(0.3); filter: blur(6px); } }
      @keyframes plInA { from { opacity: 0; transform: scale(1.1); filter: blur(4px); } }
      @keyframes plInB { from { opacity: 0; transform: scale(1.1); filter: blur(4px); } }
      @keyframes plOutA { from { opacity: 1; transform: none; filter: none; } to { opacity: 0; transform: scale(0.9); filter: blur(4px); } }
      @keyframes plLevel { 0%, 100% { transform: scaleY(0.3); } 50% { transform: scaleY(1); } }
      @keyframes plOutB { from { opacity: 1; transform: none; filter: none; } to { opacity: 0; transform: scale(0.9); filter: blur(4px); } }

      /* Shape changes are one morph: slow in, quick through the middle, a small
         overshoot, then settle. Content leaves before a shape shrinks and arrives
         after it starts to grow. */
      .pl-host {
        position: relative; max-width: 100%;
        max-height: calc(100dvh - var(--pill-top) - var(--pill-bottom) - var(--pill-lift));
        --c1: #ff8c00; --ring: rgba(255, 140, 0, 0.3);
        --morph: cubic-bezier(0.5, 0, 0.15, 1.22);
        transform-origin: var(--pill-origin-x) var(--pill-origin-y);
        transition: width 0.52s var(--morph), height 0.52s var(--morph), opacity 0.26s ease-in, transform 0.3s cubic-bezier(0.5, 0, 0.9, 0.5), filter 0.26s ease-in;
        animation: plPop 0.4s cubic-bezier(0.3, 1.5, 0.5, 1) backwards;
      }
      .pl-host.shrink {
        transition-duration: 0.42s, 0.42s, 0.26s, 0.3s, 0.26s;
        transition-timing-function: cubic-bezier(0.5, 0, 0.2, 1), cubic-bezier(0.5, 0, 0.2, 1), ease-in, cubic-bezier(0.5, 0, 0.9, 0.5), ease-in;
        transition-delay: 0.08s, 0.08s, 0s, 0s, 0s;
      }
      .pl-host.acting { --c1: #ff7a00; --ring: rgba(255, 140, 0, 0.42); }
      .pl-host.watching { --c1: #ffa500; --ring: rgba(255, 140, 0, 0.3); }
      .pl-host.calling { --c1: #a78bfa; --ring: rgba(139, 92, 246, 0.45); }
      .pl-host.guarded, .pl-host.partial { --c1: #f5a524; --ring: rgba(245, 165, 36, 0.65); }
      .pl-host.done { --c1: #34d399; --ring: rgba(52, 211, 153, 0.55); }
      .pl-host.error { --c1: #f87171; --ring: rgba(248, 113, 113, 0.55); }
      .pl-host.waiting, .pl-host.closed, .pl-host.stopped { --c1: #94a3b8; --ring: rgba(255, 255, 255, 0.22); }
      .pl-host.gone { opacity: 0; transform: translateY(var(--pill-enter-y)) scale(0.3); filter: blur(6px); }
      .pl-host.ask { --ring: rgba(255, 140, 0, 0.6); /* design-literal-ok: --fsb-ov-bar-ring */ }

      .pl-body {
        position: relative; display: flex; flex-direction: column; align-items: stretch;
        width: 100%; height: 100%; margin: 0; padding: 0; border-radius: 18px; overflow: hidden;
        background: #000000; color: #f1f5f9; text-align: start; direction: ltr;
        font: 500 12.5px/1 system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
        box-shadow: 0 8px 32px rgba(0, 0, 0, 0.4), 0 0 0 1px var(--ring);
        transition: box-shadow 0.4s ease;
      }
      .pl-row { flex: none; display: flex; align-items: center; height: ${PILL_ROW_HEIGHT}px; padding: 0 14px 0 12px; white-space: nowrap; transition: opacity 0.3s ease 0.16s; }
      .pl-mark { flex: none; display: block; width: 32px; height: 17px; color: #ffffff; }
      .pl-wm { display: block; width: 27.05px; height: 17px; overflow: visible; fill: currentColor; }
      .pl-host.waiting .pl-mark { opacity: 0.5; }
      .pl-div { flex: none; width: 1px; height: 14px; margin: 0 10px; background: rgba(255, 255, 255, 0.16); }
      /* The top line slides out from the docked edge as the seed stretches,
         and tucks back in first on the way out. */
      .pl-div, .pl-time, .pl-ok { transition: opacity 0.3s ease 0.14s, transform 0.5s var(--morph) 0.08s; }
      .pl-time { transition-delay: 0.24s, 0.16s; }
      .pl-host.seed .pl-div, .pl-host.seed .pl-agent, .pl-host.seed .pl-time, .pl-host.seed .pl-ok {
        opacity: 0; transform: translateX(var(--pill-reveal-x)); transition: opacity 0.14s ease, transform 0.2s ease;
      }
      .pl-agent {
        flex: none; height: 36px; overflow: hidden;
        font: 400 9.6px/36px ${PILL_MONO}; letter-spacing: 0.16em; text-transform: uppercase; color: #94a3b8; white-space: nowrap;
        transition: width 0.52s var(--morph), opacity 0.3s ease 0.14s, transform 0.5s var(--morph) 0.08s;
      }
      .pl-name { display: block; transform-origin: left center; }
      .pl-name.a { animation: plInA 0.42s cubic-bezier(0.16, 1, 0.3, 1); }
      .pl-name.b { animation: plInB 0.42s cubic-bezier(0.16, 1, 0.3, 1); }
      .pl-host.anon .pl-div, .pl-host.anon .pl-agent { display: none; }
      .pl-gap { flex: 1 1 10px; min-width: 10px; }
      .pl-ok { display: none; flex: none; width: 12px; height: 12px; margin-right: 8px; fill: none; stroke: #34d399; stroke-width: 1.8px; stroke-linecap: round; stroke-linejoin: round; }
      .pl-host.done .pl-ok { display: block; }
      /* The microphone is open. The bars are the text box's (ui/heads-up.css), which has its own while it is open. */
      .pl-lvl { display: none; flex: none; align-items: center; gap: 2px; height: 14px; margin-right: 8px; transition: opacity 0.3s ease 0.14s; }
      .pl-host.voice:not(.ask):not(.steer) .pl-lvl { display: flex; }
      .pl-host.seed .pl-lvl { opacity: 0; }
      .pl-lvl i { display: block; width: 2px; height: 14px; border-radius: 1px; background: #ff8c00; animation: plLevel 0.9s ease-in-out infinite; /* design-literal-ok: --fsb-ov-accent */ }
      .pl-lvl i:nth-child(2) { animation-delay: -0.45s; }
      .pl-lvl i:nth-child(3) { animation-delay: -0.2s; }
      .pl-lvl i:nth-child(4) { animation-delay: -0.65s; }
      .pl-lvl i:nth-child(5) { animation-delay: -0.1s; }
      .pl-host.hears .pl-lvl i { animation-duration: 0.42s; }
      .pl-time { flex: none; font: 400 10.5px/1 ${PILL_MONO}; letter-spacing: 0.04em; color: #94a3b8; white-space: nowrap; }

      /* The status takes a line of its own under the name, and wraps once before
         the pill gets any wider. */
      .pl-text { position: relative; flex: none; display: block; margin-top: -5px; padding: 0 14px 10px 12px; transition: opacity 0.3s ease 0.14s, transform 0.5s var(--morph) 0.08s; }
      .pl-in, .pl-out, .pl-said, .pl-unlocked { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; line-height: 17px; overflow-wrap: anywhere; transform-origin: left top; }
      .pl-out { position: absolute; left: 12px; top: 0; right: 14px; opacity: 0; }
      .pl-in.a { animation: plInA 0.42s cubic-bezier(0.16, 1, 0.3, 1); }
      .pl-in.b { animation: plInB 0.42s cubic-bezier(0.16, 1, 0.3, 1); }
      .pl-out.a { animation: plOutA 0.3s ease; }
      .pl-out.b { animation: plOutB 0.3s ease; }
      .pl-host.waiting .pl-in, .pl-host.waiting .pl-out { color: #94a3b8; }
      /* While the user speaks to FSB their words have the line. The status goes on under them. */
      .pl-said { color: #ffb45c; /* design-literal-ok: --fsb-ov-pill-said */ }
      .pl-host:not(.said) .pl-said, .pl-host.said .pl-in, .pl-host.said .pl-out { display: none; }
      /* So has, for a few seconds, that FSB could not tell who spoke. */
      .pl-unlocked { animation: plInA 0.42s cubic-bezier(0.16, 1, 0.3, 1); }
      .pl-host:not(.unlocked) .pl-unlocked, .pl-host.said .pl-unlocked, .pl-host.unlocked .pl-in, .pl-host.unlocked .pl-out { display: none; }
      .pl-live { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
      .pl-count { display: none; flex: none; font: 400 10.5px/17px ${PILL_MONO}; letter-spacing: 0.04em; color: #ffb45c; white-space: nowrap; }
      .pl-text.split { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; }
      .pl-text.split .pl-in { display: block; flex: 1 1 auto; min-width: 0; white-space: nowrap; text-overflow: ellipsis; }
      .pl-text.split .pl-count { display: block; }
      .pl-host.head .pl-text, .pl-host.seed .pl-text { opacity: 0; transform: translateY(var(--pill-detail-y)); transition: opacity 0.14s ease, transform 0.2s ease; }

      /* The third row: a capability call, a blocked site, or the agent id. */
      .pl-more { flex: none; display: block; margin-top: -6px; padding: 0 14px 0 12px; opacity: 0; transform: translateY(var(--pill-detail-y)); transition: opacity 0.14s ease, transform 0.2s ease; }
      .pl-host.more .pl-more { opacity: 1; transform: none; transition: opacity 0.3s ease 0.14s, transform 0.5s var(--morph) 0.08s; }
      .pl-meta { display: none; align-items: center; gap: 10px; height: 26px; padding-bottom: 8px; font: 400 10px/1 ${PILL_MONO}; letter-spacing: 0.18em; text-transform: uppercase; color: #94a3b8; white-space: nowrap; }
      .pl-host.k-who .pl-meta, .pl-host.k-cap .pl-meta { display: flex; }
      .pl-tick { flex: none; width: 24px; height: 1.5px; border-radius: 2px; background: var(--c1); }
      .pl-slug { flex: 1 1 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; font-size: 9.5px; letter-spacing: 0; text-transform: none; color: #cbd5e1; }
      .pl-tag { flex: none; letter-spacing: 0.1em; color: #34d399; }
      .pl-tag.guarded { color: #f5a524; }
      .pl-host.k-cap .pl-tick, .pl-host.k-cap .pl-who, .pl-host.k-who .pl-slug, .pl-host.k-who .pl-tag { display: none; }
      .pl-note { display: none; height: 44px; overflow: hidden; font: 400 11.5px/17px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; color: #f5cf8f; }
      .pl-host.k-guard .pl-note { display: block; }

      /* The bar's text box, an extension frame (content/heads-up.js). It fills
         the ask bar, and sits in a box of its own under a run's status. It has
         the open bar's width from the start, so its text never wraps anew while
         the pill grows. */
      .pl-field { position: absolute; left: 16px; width: calc(var(--pill-bar, ${PILL_BAR_W}px) - 30px); top: 0; bottom: 0; opacity: 0; visibility: hidden; transition: opacity 0.14s ease, transform 0.2s ease, visibility 0s linear 0.14s; }
      .pl-field iframe { display: block; width: 100%; height: 100%; border: 0; background: transparent; color-scheme: dark; pointer-events: var(--fsb-pill-hit, auto); }
      .pl-host.ask .pl-field, .pl-host.steer .pl-field { opacity: 1; visibility: visible; transition: opacity 0.3s ease 0.2s, transform 0.5s var(--morph) 0.14s, visibility 0s; }
      .pl-host.ask .pl-row, .pl-host.ask .pl-text, .pl-host.ask .pl-more { opacity: 0; transition: opacity 0.14s ease; }
      .pl-field.box { left: 8px; width: calc(var(--pill-bar, ${PILL_BAR_W}px) - 16px); bottom: 8px; top: auto; height: var(--pill-field, ${PILL_FIELD_HEIGHT}px); border-radius: 12px; overflow: hidden; background: rgba(255, 255, 255, 0.06); box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.1); }
      /* A box that gets taller waits for the pill to grow, so it never covers the status line. */
      .pl-field.box { min-height: ${PILL_FIELD_HEIGHT}px; max-height: calc(100% - ${PILL_ROW_HEIGHT + 5 + 17 + PILL_FIELD_GAPS.above + PILL_FIELD_GAPS.below}px); }
      .pl-host:not(.steer) .pl-field.box { transform: translateY(6px); }
      .pl-host.typing .pl-field.box { box-shadow: inset 0 0 0 1px rgba(255, 140, 0, 0.6); }
      .pl-host.steer .pl-in, .pl-host.steer .pl-out, .pl-host.steer .pl-said, .pl-host.steer .pl-unlocked { -webkit-line-clamp: 1; }
      /* A click on the pill opens the bar; this is the same for the keyboard. */
      .pl-open { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; padding: 0; border: 0; border-radius: 18px; background: none; pointer-events: none; }
      .pl-open:focus-visible { outline: 2px solid #ffb45c; outline-offset: 2px; }

      /* The toolbar icon's four motions, carried onto the pill and driven from
         one clock by script: sweep on the track, orbit and ring on the border,
         breathe on the wordmark. */
      .pl-track { position: absolute; left: 12px; right: 14px; bottom: 4px; height: 2px; border-radius: 1px; overflow: hidden; background: rgba(255, 255, 255, 0.1); opacity: 0; transition: opacity 0.3s ease; }
      .pl-host.track:not(.ask):not(.steer) .pl-track { opacity: 1; }
      .pl-fill { display: block; width: 38%; height: 100%; border-radius: 1px; background: linear-gradient(90deg, #ff8c00, #ff6600); }
      .pl-host.det .pl-fill { width: 100%; transform-origin: 0 50%; transition: transform 0.3s ease-out; }
      .pl-host.done .pl-fill, .pl-host.error .pl-fill, .pl-host.partial .pl-fill, .pl-host.stopped .pl-fill { width: 100%; transform: none !important; }
      .pl-host.done .pl-fill { background: #34d399; }
      .pl-host.error .pl-fill { background: #f87171; }
      .pl-host.partial .pl-fill { background: #f5a524; }
      .pl-host.stopped .pl-fill { background: #94a3b8; }
      .pl-ring { position: absolute; left: 0; top: 0; width: 100%; height: 100%; overflow: visible; pointer-events: none; filter: drop-shadow(0 0 3px var(--c1)); }
      .pl-bead { fill: none; stroke: #ff7a00; stroke-width: 1.5px; stroke-linecap: round; opacity: 0; transition: opacity 0.3s ease; }
      .pl-cap { fill: none; stroke: #8b5cf6; stroke-width: 2px; opacity: 0; }
      .pl-ping { position: absolute; left: 0; top: 0; width: 100%; height: 100%; border-radius: 18px; pointer-events: none; }

      /* Reduced motion: no transitions and no keyframes. Shapes and colours
         still change, and the motions hold still. */
      @media (prefers-reduced-motion: reduce) {
        .pl-host, .pl-host.shrink { animation: none; transition: none; }
        .pl-lvl i { animation: none; transform: scaleY(0.6); }
        .pl-body, .pl-row, .pl-div, .pl-agent, .pl-time, .pl-lvl, .pl-ok, .pl-text, .pl-more, .pl-host.more .pl-more, .pl-track, .pl-host.det .pl-fill, .pl-bead, .pl-field { transition: none; }
        .pl-in.a, .pl-in.b, .pl-out.a, .pl-out.b, .pl-name.a, .pl-name.b, .pl-unlocked { animation: none; }
      }
    `;

  function pillMarkup() {
    return '' +
      '<div class="pl-body">' +
        '<div class="pl-row">' +
          '<span class="pl-mark" translate="no">' + PILL_WORDMARK_SVG + '</span>' +
          '<span class="pl-div"></span>' +
          '<span class="pl-agent" translate="no"><span class="pl-name b"></span></span>' +
          '<span class="pl-gap"></span>' +
          '<svg class="pl-ok" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 6.4 L5 8.8 L9.6 3.6"></path></svg>' +
          '<span class="pl-lvl" role="img"><i></i><i></i><i></i><i></i><i></i></span>' +
          '<span class="pl-time">0:00</span>' +
        '</div>' +
        '<div class="pl-text"><span class="pl-out" aria-hidden="true"></span><span class="pl-in"></span><span class="pl-said words" dir="auto" aria-hidden="true"></span><span class="pl-unlocked"></span><span class="pl-count"></span></div>' +
        '<span class="pl-live words" role="status"></span>' +
        '<div class="pl-more">' +
          '<div class="pl-meta"><span class="pl-tick"></span><span class="pl-who" translate="no"></span><span class="pl-slug" translate="no"></span><span class="pl-tag"></span></div>' +
          '<div class="pl-note" dir="auto"></div>' +
        '</div>' +
        '<div class="pl-track"><span class="pl-fill"></span></div>' +
        '<div class="pl-field"></div>' +
      '</div>' +
      '<button type="button" class="pl-open"></button>' +
      '<span class="pl-ping"></span>' +
      '<svg class="pl-ring" aria-hidden="true">' +
        '<rect class="pl-bead" x="0" y="0" width="100%" height="100%" rx="18"></rect>' +
        '<rect class="pl-cap" x="0" y="0" width="100%" height="100%" rx="18"></rect>' +
      '</svg>';
  }

  // cubic-bezier(x1, y1, x2, y2) at x, solved by bisection.
  function pillBezier(x1, y1, x2, y2, x) {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    var lo = 0;
    var hi = 1;
    var t = x;
    for (var i = 0; i < 20; i++) {
      t = (lo + hi) / 2;
      var u = 1 - t;
      if (3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t < x) lo = t; else hi = t;
    }
    var v = 1 - t;
    return 3 * v * v * t * y1 + 3 * v * t * t * y2 + t * t * t;
  }

  // One frame of a motion at cycle position p (0..1), with the icon's numbers:
  // sweep travels -120% to 320% of the fill's width, ease-in-out; ring alpha goes
  // 0.9 to 0.35 over 70% of the cycle and back, with the ping spreading as it
  // fades; breathe peaks at half the cycle.
  function pillMotionFrame(form, p) {
    var m = { sweepX: 0, ring: 0, ping: 0, travel: 0, peak: 0 };
    if (form === 'sweep') {
      m.sweepX = -120 + 440 * pillBezier(0.42, 0, 0.58, 1, p);
    } else if (form === 'ring') {
      if (p < 0.7) {
        var o = pillBezier(0, 0, 0.58, 1, p / 0.7);
        m.ring = 0.9 - 0.55 * o;
        m.ping = 0.55 * (1 - o);
        m.travel = o;
      } else {
        m.ring = 0.35 + 0.55 * pillBezier(0, 0, 0.58, 1, (p - 0.7) / 0.3);
      }
    } else if (form === 'breathe') {
      m.peak = p < 0.5
        ? pillBezier(0.42, 0, 0.58, 1, p / 0.5)
        : 1 - pillBezier(0.42, 0, 0.58, 1, (p - 0.5) / 0.5);
    }
    return m;
  }

  function pillReducedMotion() {
    try {
      return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (e) {
      return false;
    }
  }

  // Width of a status line in the pill's own text style, plus the design's 6px.
  var pillMeasureContext = null;
  function pillTextWidth(text) {
    if (!text) return 0;
    try {
      if (pillMeasureContext === null) {
        var canvas = document.createElement('canvas');
        pillMeasureContext = (canvas && typeof canvas.getContext === 'function' && canvas.getContext('2d')) || false;
      }
      if (pillMeasureContext) {
        pillMeasureContext.font = PILL_STATUS_FONT;
        return Math.ceil(pillMeasureContext.measureText(text).width) + 6;
      }
    } catch (e) {
      pillMeasureContext = false;
    }
    return Math.ceil(text.length * 6.8) + 6;
  }

  // The name, the timer and the count are set in a monospace font, so their widths
  // follow from the character count. The per-character widths were measured for
  // Space Mono (0.612em); the platform fonts are no wider (Monaco 0.606em).
  function pillMonoWidth(text, perChar) {
    return text ? Math.ceil(text.length * perChar) : 0;
  }

  function pillSetStyle(el, cache, key, prop, value) {
    if (cache[key] === value) return;
    cache[key] = value;
    el.style[prop] = value;
  }

  class ProgressOverlay {
    constructor() {
      this.host = null;
      this.shadow = null;
      this.container = null;             // the .pl-host element inside the shadow root
      this._startTime = null;
      this._timerRAF = null;
      this._frozen = false;
      this._autoHideTimer = null;        // the hold after a final state
      this._autoDestroyTimer = null;     // the last exit beat
      // Phase 229-01 cadence/stability fields:
      this._pendingDisplay = null;       // latest queued text payload
      this._textDebounceTimer = null;    // setTimeout handle
      this._lastTextWriteAt = 0;         // performance.now() of last visible text write
      this._lastVisiblePercent = 0;      // monotonic clamp floor
      this._inTopLayer = false;
      this._reduced = false;
      this._stage = 2;                   // spawn: 0 seed, 1 top line, 2 full
      this._leaving = 0;                 // exit: 1 folding, 2 seed, 3 gone
      this._beats = [];
      this._foldTimer = null;
      this._folded = false;
      this._foldDelay = PILL_FOLD_AFTER_MS;
      this._actionInFlight = false;
      this._peek = false;
      this._motion = null;               // { form, startedAt } from the toolbar icon
      this._shownEnglish = null;         // the English of the status line now showing
      this._lastDetail = null;
      this._flip = 0;
      this._nameFlip = 0;
      this._lastArea = 0;
      this._styledArea = 0;              // the area the browser last drew; shrinking is measured from it
      this._styledAreaRAF = null;        // the next frame, which moves _styledArea forward
      this._paint = null;                // element refs and last painted values for the motion loop
      this._onPointerMove = null;
      this._onPointerLeave = null;
      this._bar = null;                  // the open bar: 'ask', 'steer', or null
      this._fieldH = PILL_FIELD_HEIGHT;  // the text box's height, as its frame reports it
      this._pinned = false;              // the bar or an answer keeps the pill up
      this._voice = null;                // voice mode: 'listening', 'hearing', or null
      this._said = '';                   // the user's own words while they speak
      this._unlocked = false;            // FSB could not tell who spoke, and says so: true, or 'read' once an answer to the user has the line
      this._view = this._freshView();
    }

    _freshView() {
      return {
        phaseTone: 'thinking', tone: 'thinking', name: '', agentId: '', time: '0:00',
        count: '', percent: null, kind: null, lastKind: 'who',
        measuredText: null, statusW: 0
      };
    }

    /**
     * Phase 229-01 (OVERLAY-01): debounced status-text writer.
     * Coalesces bursts of text changes inside PROGRESS_TEXT_DEBOUNCE_MS to the
     * latest payload. Bypasses the debounce when isFinal === true so the
     * completion state renders without delay.
     */
    _scheduleTextWrite(wantsText, isFinal) {
      if (!this.container) return;
      if (isFinal) {
        if (this._textDebounceTimer !== null) {
          clearTimeout(this._textDebounceTimer);
          this._textDebounceTimer = null;
        }
        this._pendingDisplay = wantsText;
        this._flushPendingText();
        return;
      }
      this._pendingDisplay = wantsText;
      var now = performance.now();
      var elapsed = now - this._lastTextWriteAt;
      // Phase 230: first write of session bypasses dwell floor (don't sit on a blank pill).
      var isFirstWrite = this._lastTextWriteAt === 0;
      var dwellFloor = isFirstWrite ? 0 : MIN_DISPLAY_DURATION_MS;
      var debounceFloor = PROGRESS_TEXT_DEBOUNCE_MS;
      var requiredWait = Math.max(debounceFloor, dwellFloor);
      if (elapsed >= requiredWait && this._textDebounceTimer === null) {
        this._flushPendingText();
        return;
      }
      if (this._textDebounceTimer === null) {
        var self = this;
        var delay = Math.max(0, requiredWait - elapsed);
        this._textDebounceTimer = setTimeout(function() {
          self._textDebounceTimer = null;
          self._flushPendingText();
        }, delay);
      }
      // else: existing timer will pick up the latest _pendingDisplay when it fires.
    }

    /**
     * Phase 229-01: flush the latest pending text payload to the DOM. A new
     * line comes forward while the old one falls back behind it.
     */
    _flushPendingText() {
      if (!this.container || !this._pendingDisplay) return;
      var p = this._pendingDisplay;
      this._pendingDisplay = null;
      this._lastTextWriteAt = performance.now();
      var inEl = this.container.querySelector('.pl-in');
      var outEl = this.container.querySelector('.pl-out');
      var english = p.detail || '';
      if (english !== this._shownEnglish) {
        if (outEl) {
          outEl.textContent = inEl ? inEl.textContent : '';
          outEl.setAttribute('dir', (inEl && inEl.getAttribute('dir')) || 'auto');
          outEl.classList.toggle('words', !!inEl && inEl.classList.contains('words'));
        }
        writeLabel(inEl, english);
        if (inEl) inEl.classList.toggle('words', !OVERLAY_LABELS[english] && TOOK.test(english));
        this._shownEnglish = english;
        // The user is not looking at the pill while they talk: what FSB took is read out.
        if (this._voice && /^Got it(\.|$)/.test(english)) this._setText('.pl-live', inEl ? inEl.textContent : '');
        // What became of their words matters more than that FSB could not tell whose they were.
        if (this._unlocked && ANSWERED.test(english)) this._unlocked = 'read';
        this._flip = 1 - this._flip;
        var side = this._flip ? 'a' : 'b';
        [inEl, outEl].forEach(function (el) {
          if (!el) return;
          el.classList.toggle('a', side === 'a');
          el.classList.toggle('b', side === 'b');
        });
      }
      var countEl = this.container.querySelector('.pl-count');
      if (countEl && countEl.textContent !== (p.count || '')) countEl.textContent = p.count || '';
      this._view.count = p.count || '';
      this._folded = false;
      this._armFold();
      this._render();
    }

    /**
     * Format elapsed milliseconds as M:SS (e.g., "0:42", "1:05")
     * No leading zero on minutes per D-03.
     */
    _formatElapsed(ms) {
      var totalSeconds = Math.floor(ms / 1000);
      var minutes = Math.floor(totalSeconds / 60);
      var seconds = totalSeconds % 60;
      return minutes + ':' + (seconds < 10 ? '0' : '') + seconds;
    }

    _setTime(text) {
      var lengthChanged = text.length !== this._view.time.length;
      this._view.time = text;
      var timeEl = this.container ? this.container.querySelector('.pl-time') : null;
      if (timeEl) timeEl.textContent = text;
      if (lengthChanged) this._render();
    }

    /**
     * One requestAnimationFrame loop for the pill's lifetime: it ticks the
     * elapsed time and paints the icon's motion.
     */
    _startTimerLoop() {
      if (this._timerRAF !== null) return;
      var self = this;
      function tick() {
        self._timerRAF = null;
        if (!self.container) return;
        self._tick();
        if (self._frozen) return;
        self._timerRAF = requestAnimationFrame(tick);
      }
      this._timerRAF = requestAnimationFrame(tick);
    }

    _stopTimerLoop() {
      if (this._timerRAF !== null) {
        cancelAnimationFrame(this._timerRAF);
        this._timerRAF = null;
      }
    }

    _tick() {
      if (this._startTime && !this._frozen) {
        var time = this._formatElapsed(performance.now() - this._startTime);
        if (time !== this._view.time) this._setTime(time);
      }
      // A language change redraws the status in place, so measure it again.
      var inEl = this.container.querySelector(this._line());
      if (inEl && inEl.textContent !== this._view.measuredText) this._render();
      this._paintMotion(Date.now());
    }

    _paintMotion(now) {
      var c = this.container;
      if (!c) return;
      var q = this._paint;
      if (!q || q.root !== c) {
        q = this._paint = {
          root: c,
          mark: c.querySelector('.pl-mark'),
          fill: c.querySelector('.pl-fill'),
          bead: c.querySelector('.pl-bead'),
          cap: c.querySelector('.pl-cap'),
          ping: c.querySelector('.pl-ping'),
          last: {}
        };
      }
      if (!q.mark || !q.fill || !q.bead || !q.cap || !q.ping) return;
      var v = this._view;
      var ended = !!PILL_ENDED[v.tone];
      var still = ended || !!PILL_UNTIMED[v.tone];
      var form = !still && this._motion && PILL_FORMS[this._motion.form] ? this._motion.form : null;
      // Reduced motion holds every form at its first frame, the orbit's bead included.
      var p = 0;
      if (form && !this._reduced) {
        var period = PILL_FORMS[form];
        var into = (now - this._motion.startedAt) % period;
        p = (into < 0 ? into + period : into) / period;
      }
      var m = this._reduced
        ? { sweepX: 0, ring: 0.9, ping: 0, travel: 0, peak: -1 }
        : pillMotionFrame(form, p);

      var sweep = form === 'sweep' && v.percent === null;
      // Under an answer the pill is done and still: the check and the ring say so.
      c.classList.toggle('track', (ended && !this._pinned) || v.percent !== null || sweep);
      if (sweep) {
        pillSetStyle(q.fill, q.last, 'fill', 'transform', 'translateX(' + m.sweepX.toFixed(1) + '%)');
      } else if (q.last.fill && q.last.fill.indexOf('translateX') === 0) {
        pillSetStyle(q.fill, q.last, 'fill', 'transform', v.percent !== null ? 'scaleX(' + (v.percent / 100) + ')' : '');
      }

      var orbit = form === 'orbit';
      pillSetStyle(q.bead, q.last, 'bead', 'opacity', orbit ? '1' : '0');
      if (orbit) {
        var w = c.clientWidth || this._lastW || 0;
        var h = c.clientHeight || this._lastH || 0;
        var perimeter = 2 * (w + h) - 144 + 2 * Math.PI * 18;
        pillSetStyle(q.bead, q.last, 'beadDash', 'strokeDasharray', (0.12 * perimeter).toFixed(1) + ' ' + (0.88 * perimeter).toFixed(1));
        // Starts at top centre, like the icon's bead.
        pillSetStyle(q.bead, q.last, 'beadOffset', 'strokeDashoffset', (-(p * perimeter + (w - 36) / 2)).toFixed(1));
      }

      var ring = form === 'ring';
      pillSetStyle(q.cap, q.last, 'cap', 'opacity', ring ? m.ring.toFixed(3) : '0');
      // On the page the ping can spread outward, as the icon's design intended.
      pillSetStyle(q.ping, q.last, 'ping', 'boxShadow', ring && m.ping > 0
        ? '0 0 0 ' + (8 * m.travel).toFixed(1) + 'px rgba(139, 92, 246, ' + m.ping.toFixed(3) + ')'
        : 'none');

      var breathe = form === 'breathe' && m.peak >= 0;
      pillSetStyle(q.mark, q.last, 'markOpacity', 'opacity', breathe ? (0.45 + 0.55 * m.peak).toFixed(3) : '');
      pillSetStyle(q.mark, q.last, 'markFilter', 'filter', breathe
        ? 'drop-shadow(0 0 ' + (6 * m.peak).toFixed(2) + 'px rgba(255, 140, 0, ' + (0.95 * m.peak).toFixed(2) + '))'
        : '');
    }

    /**
     * Work out the pill's shape from its state and write it as explicit px, so
     * width and height ease instead of jumping.
     */
    _render() {
      var c = this.container;
      if (!c) return;
      var v = this._view;
      var ended = !!PILL_ENDED[v.tone];
      var leaving = this._leaving > 0;
      var bar = this._bar;
      var seed = !bar && (this._stage === 0 || this._leaving >= 2);
      var peek = this._peek && !ended && !leaving && !!v.agentId;
      var kind = leaving || bar ? null : (v.kind || (peek ? 'who' : null));
      if (kind) v.lastKind = kind;

      var said = !!this._said;
      var unlocked = this._unlocked === true;
      var voice = !!this._voice;
      var inEl = c.querySelector(this._line());
      var statusText = inEl ? inEl.textContent : '';
      if (statusText !== v.measuredText) {
        v.measuredText = statusText;
        v.statusW = pillTextWidth(statusText);
      }
      var nameW = pillMonoWidth(v.name, 7.3);
      var timeW = pillMonoWidth(v.time, 6.75) + 1;
      var headW = 12 + 32 + (v.name ? 21 + nameW : 0) + 10 + (v.tone === 'done' ? 20 : 0) + (voice ? PILL_LEVEL_W : 0) + timeW + 14;
      var lines = 1;
      var lineW;
      var count = said || unlocked ? '' : v.count;
      if (count) {
        var countW = pillMonoWidth(count, 6.75) + 1;
        lineW = Math.min(PILL_MAX_W, Math.max(headW, v.statusW + 10 + countW + 26));
      } else {
        lines = v.statusW > PILL_MAX_W - 30 ? 2 : 1;
        lineW = Math.min(PILL_MAX_W, Math.max(headW, v.statusW + 26));
      }
      // A capability call and a blocked site take the full width.
      var fullW = kind === 'cap' || kind === 'guard' ? PILL_MAX_W : lineW;
      var fullH = PILL_ROW_HEIGHT + 5 + lines * 17 + (kind === 'guard' ? 38 : kind ? 20 : 0);
      // Three shapes to morph between: the seed (wordmark only), the top line, and the full pill.
      // The open bar is a fourth: the text box, alone or under one line of status.
      var head = !seed && !bar && (this._stage === 1 || this._leaving === 1 || (((this._folded && !said && !unlocked) || !statusText) && !kind));
      var w = seed ? 56 : head ? headW : fullW;
      var h = seed || head ? PILL_ROW_HEIGHT : fullH;
      if (bar) {
        w = this._barWidth();
        c.style.setProperty('--pill-bar', w + 'px');
        h = bar === 'ask' ? this._fieldH : PILL_ROW_HEIGHT + 5 + 17 + PILL_FIELD_GAPS.above + this._fieldH + PILL_FIELD_GAPS.below;
      }
      var area = w * h;
      // update() can render more than once before the next frame, and the browser
      // takes the transition timing from the style it lands on then. Measure the
      // direction from the shape the last frame drew, so a repeat render with the
      // same shape cannot undo the shrink timing.
      if (this._styledAreaRAF === null) {
        this._styledArea = this._lastArea;
        var self = this;
        this._styledAreaRAF = requestAnimationFrame(function () { self._styledAreaRAF = null; });
      }
      var shrinking = area < this._styledArea - 1;
      this._lastArea = area;
      this._lastW = w;
      this._lastH = h;

      PILL_TONES.forEach(function (tone) { c.classList.toggle(tone, tone === v.tone); });
      c.classList.toggle('seed', seed);
      c.classList.toggle('head', head);
      c.classList.toggle('more', !seed && !head && !!kind);
      c.classList.toggle('shrink', shrinking);
      c.classList.toggle('gone', this._leaving >= 3);
      c.classList.toggle('anon', !v.name);
      c.classList.toggle('closed', v.tone === 'closed');
      c.classList.toggle('voice', voice);
      c.classList.toggle('hears', this._voice === 'hearing');
      c.classList.toggle('said', said);
      c.classList.toggle('unlocked', unlocked);
      c.classList.toggle('ask', bar === 'ask');
      c.classList.toggle('steer', bar === 'steer');
      c.classList.toggle('det', v.percent !== null && !ended);
      ['who', 'cap', 'guard'].forEach(function (k) { c.classList.toggle('k-' + k, v.lastKind === k); });
      var textEl = c.querySelector('.pl-text');
      if (textEl) textEl.classList.toggle('split', !!count);
      var agentEl = c.querySelector('.pl-agent');
      if (agentEl) agentEl.style.width = nameW + 'px';
      c.style.width = w + 'px';
      c.style.height = h + 'px';
      // The bar's card opens beside the pill and takes the room that is left.
      if (this.placement) this.placement.dock.style.setProperty('--pill-height', h + 'px');
    }

    // The bar's width, less on a page too narrow for it and its buttons.
    _barWidth() {
      var area = this.placement && this.placement.area ? this.placement.area.clientWidth : 0;
      if (!area) return PILL_BAR_W;
      return Math.min(PILL_BAR_W, Math.max(PILL_BAR_MIN_W, area - PILL_BAR_SIDES));
    }

    /**
     * Opens the pill into the bar (content/heads-up.js), or closes it: 'ask' is
     * the text box alone, 'steer' the box under the run's status, null the pill.
     */
    setBar(bar) {
      if (this._bar === bar) return;
      this._bar = bar;
      if (!this.container) return;
      var field = this.container.querySelector('.pl-field');
      // The box keeps its shape while it fades out.
      if (field && bar) field.classList.toggle('box', bar === 'steer');
      this._peek = false;
      this._writeSaid();
      this._render();
    }

    /** Voice mode in this tab: 'listening', 'hearing' while the user speaks, or null. */
    setVoice(voice) {
      if (this._voice === voice) return;
      this._voice = voice;
      if (!voice) this._said = '';
      if (!this.container) return;
      this._writeSaid();
      this._render();
    }

    /**
     * The user's own words while they speak. They take the status line until ''
     * gives it back. Kept from screen readers, which would talk over the user.
     */
    setSaid(text) {
      this._said = this._voice ? String(text || '') : '';
      if (!this.container) return;
      this._writeSaid();
      this._render();
    }

    /**
     * FSB could not tell who spoke: that has the status line for as long as the worker
     * says so, unless the user's own words do. A screen reader hears it once each time.
     */
    setUnlocked(on) {
      if (!!this._unlocked === on) return;
      this._unlocked = on;
      if (!this.container) return;
      var el = this.container.querySelector('.pl-unlocked');
      var live = this.container.querySelector('.pl-live');
      if (!el || !live) return;
      var before = el.textContent;
      if (on) writeKeyed(el, 'lang_voice_unlocked', "Can't tell voices apart");
      else el.textContent = '';
      // Emptied afterwards: the same words again would be no news to a screen reader.
      if (on || live.textContent === before) live.textContent = el.textContent;
      this._render();
    }

    // What the status line shows now: the user's words, that FSB could not tell who spoke, or the status.
    _line() {
      return this._said ? '.pl-said' : this._unlocked === true ? '.pl-unlocked' : '.pl-in';
    }

    // The last words are the ones to see, so the line drops the first.
    _writeSaid() {
      var el = this.container.querySelector('.pl-said');
      if (!el) return;
      var words = this._said;
      var room = this._bar ? this._barWidth() - 40 : 1.8 * (PILL_MAX_W - 30);
      while (words && pillTextWidth(words) > room) {
        var next = words.replace(/^…?\S+\s+/, '…');
        words = next === words ? '…' + words.slice(words[0] === '…' ? 9 : 8) : next;
      }
      el.textContent = words ? ov('headsup_voice_said', '“$WORDS$”', { words: words }) : '';
    }

    /** The text box's height, as its frame reports it. */
    setFieldHeight(height) {
      var next = Math.max(PILL_FIELD_HEIGHT, Math.min(220, Math.round(Number(height) || 0)));
      if (next === this._fieldH) return;
      this._fieldH = next;
      if (!this.container) return;
      this.container.style.setProperty('--pill-field', next + 'px');
      this._render();
    }

    /** Something is to be shown on a pill that is leaving: it comes back as it was. */
    stay() {
      if (!this._leaving) return;
      this._clearBeats();
      if (this._autoDestroyTimer !== null) {
        clearTimeout(this._autoDestroyTimer);
        this._autoDestroyTimer = null;
      }
      this._leaving = 0;
      this._stage = 2;
      this._render();
    }

    /** While true, no status can take the pill away: the bar or an answer is up. */
    pin(on) {
      this._pinned = !!on;
    }

    /**
     * Shows how a run ended, as the worker reports it, or that nothing works
     * while voice mode listens. The pill stays while it is pinned; otherwise it
     * leaves after the hold.
     */
    showEnd(tone, elapsedMs) {
      if (!this.container) return;
      this._revive();
      var v = this._view;
      v.phaseTone = v.tone = PILL_END_LINES[tone] ? tone : 'done';
      v.kind = null;
      v.percent = null;
      if (v.name) this._setName('');
      v.agentId = '';
      this._frozen = true;
      this._stopTimerLoop();
      this._setTime(PILL_UNTIMED[tone] ? '' : this._formatElapsed(Math.max(0, Number(elapsedMs) || 0)));
      this._lastDetail = PILL_END_LINES[v.tone];
      this._scheduleTextWrite({ detail: this._lastDetail, count: '' }, true);
      if (!this._pinned) {
        var self = this;
        this._autoHideTimer = setTimeout(function () {
          self._autoHideTimer = null;
          self.dismiss();
        }, PILL_FINAL_HOLD_MS);
      }
      this._render();
      this._paintMotion(Date.now());
    }

    _beat(delay, fn) {
      var self = this;
      var handle = setTimeout(function () {
        self._beats = self._beats.filter(function (b) { return b !== handle; });
        if (self.container) fn();
      }, delay);
      this._beats.push(handle);
    }

    _clearBeats() {
      this._beats.forEach(function (handle) { clearTimeout(handle); });
      this._beats = [];
    }

    _clearFold() {
      if (this._foldTimer !== null) {
        clearTimeout(this._foldTimer);
        this._foldTimer = null;
      }
    }

    // Fold the status away once the action has ended and the line has been read.
    // A blocked site, a capability call in flight, an ended run and a session
    // waiting for news all stay open.
    _armFold() {
      this._clearFold();
      var v = this._view;
      if (!this.container || this._folded || this._frozen || this._leaving) return;
      if (v.tone === 'guarded' || v.tone === 'waiting' || PILL_ENDED[v.tone]) return;
      if (this._actionInFlight) return;
      if (this._motion && this._motion.form === 'ring') return;
      var self = this;
      this._foldTimer = setTimeout(function () {
        self._foldTimer = null;
        if (!self.container) return;
        self._folded = true;
        self._render();
      }, this._foldDelay);
    }

    _setName(name) {
      this._view.name = name;
      var nameEl = this.container ? this.container.querySelector('.pl-name') : null;
      if (!nameEl) return;
      nameEl.textContent = name;
      this._nameFlip = 1 - this._nameFlip;
      nameEl.classList.toggle('a', this._nameFlip === 1);
      nameEl.classList.toggle('b', this._nameFlip === 0);
    }

    _effectiveTone() {
      var v = this._view;
      return v.phaseTone === 'thinking' && this._actionInFlight ? 'acting' : v.phaseTone;
    }

    _setText(selector, text) {
      var el = this.container ? this.container.querySelector(selector) : null;
      if (el && el.textContent !== text) el.textContent = text;
      return el;
    }

    _trackPointer(on) {
      if (on && !this._onPointerMove) {
        var self = this;
        this._onPointerMove = function (event) { self._pointerAt(event.clientX, event.clientY); };
        this._onPointerLeave = function () { self._pointerAt(-1, -1); };
        try {
          window.addEventListener('pointermove', this._onPointerMove, { capture: true, passive: true });
          // Not capture: on the way down it would also hear every page element the pointer
          // leaves. Without it, <html> only hears the pointer leaving the page.
          document.documentElement.addEventListener('mouseleave', this._onPointerLeave);
        } catch (e) { /* hover is optional */ }
      } else if (!on && this._onPointerMove) {
        try {
          window.removeEventListener('pointermove', this._onPointerMove, { capture: true });
          document.documentElement.removeEventListener('mouseleave', this._onPointerLeave);
        } catch (e) { /* ignore */ }
        this._onPointerMove = null;
        this._onPointerLeave = null;
      }
    }

    _pointerAt(x, y) {
      var c = this.container;
      if (!c) return;
      var inside = false;
      if (x >= 0 && typeof c.getBoundingClientRect === 'function') {
        var r = c.getBoundingClientRect();
        inside = x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
      }
      if (inside === this._peek) return;
      this._peek = inside;
      if (this._view.agentId) this._render();
    }

    /**
     * Create the pill in Shadow DOM if not already created. It starts as the
     * seed and opens in two beats, or at once when the bar opens with it.
     * @param {boolean} [whole] - Skip the seed
     */
    create(whole) {
      if (this.host) return; // Already created

      // Create host element
      this.host = markOverlayElement(document.createElement('div'), 'progress-host');
      if (!this.host.style) {   // an XML document has no HTML elements to draw with
        this.host = null;
        return;
      }
      this.host.id = 'fsb-progress-host';
      // Reset all inherited styles and position at top of stacking context
      // z-index is kept as fallback for browsers without Popover API support
      this.host.style.cssText = `
      all: initial !important;
      display: block !important;
      position: fixed !important;
      inset: 0 !important;
      width: auto !important; height: auto !important;
      max-width: none !important; max-height: none !important; overflow: visible !important;
      z-index: 2147483647 !important;
      pointer-events: none !important;
      margin: 0 !important;
      padding: 0 !important;
      border: none !important;
      background: none !important;
    `;

      // Closed: the page can neither read the bar nor press its buttons.
      this.shadow = this.host.attachShadow({ mode: 'closed' });
      const style = document.createElement('style');
      style.textContent = PILL_CSS;
      this.shadow.appendChild(style);

      this.container = document.createElement('div');
      this.container.className = 'pl-host thinking seed anon';
      this.container.innerHTML = pillMarkup();

      // A tap on the pill, or Enter on it, opens the bar (content/heads-up.js).
      const tap = () => { if (FSB.headsUp) FSB.headsUp.tap(); };
      const openBtn = this.container.querySelector('.pl-open');
      if (openBtn) {
        writeKeyed(openBtn, 'headsup_open', 'Steer or stop the autopilot', null, 'aria-label');
        openBtn.addEventListener('click', (event) => { if (event.isTrusted) tap(); });
      }
      writeKeyed(this.container.querySelector('.pl-lvl'), 'headsup_voice_on', 'Listening', null, 'aria-label');

      this.placement = new FSB.PillPlacement(this.shadow, this.container, tap);
      watchChrome(this.container);

      this._reduced = pillReducedMotion();
      this._stage = this._reduced || whole ? 2 : 0;
      this._leaving = 0;
      if (FSB.iconMotion) this.setMotion(FSB.iconMotion);
      this._render();
      if (this._stage === 0) {
        var self = this;
        this._beat(PILL_SPAWN_BEATS[0], function () { self._stage = 1; self._render(); });
        this._beat(PILL_SPAWN_BEATS[1], function () { self._stage = 2; self._render(); });
      }
      this._trackPointer(true);
      this._startTimerLoop();

      // Promote to top layer via Popover API for guaranteed rendering above all page content.
      // This bypasses stacking context issues on complex sites like Google Docs.
      // Falls back to z-index approach if Popover API is unavailable.
      this._inTopLayer = promoteToTopLayer(this.host);
      if (!this._inTopLayer) {
        // Fallback: append to documentElement with z-index
        document.documentElement.appendChild(this.host);
      }
      // The bar puts its buttons and cards on every pill it finds.
      if (FSB.headsUp) FSB.headsUp.pillCreated();
    }

    /**
     * Update the pill from an overlay state.
     * Accepts the normalized state from buildOverlayState, or the legacy shape
     * { taskName, stepText, progress, phase } from the action path.
     */
    update(state) {
      if (!this.container) return;

      // A trigger watch that stops only drops the watching tone. Anything else
      // that clears the session goes through dismiss().
      if (state && state.lifecycle === 'cleared') {
        if (!this._frozen && this._view.phaseTone === 'watching') {
          this._view.phaseTone = 'thinking';
          this._view.tone = this._effectiveTone();
          this._render();
        }
        return;
      }

      // A new call while the pill is leaving morphs it straight back. A trigger pulse is
      // not a call: it only relabels a pill that is up, so a leaving pill keeps leaving.
      if (this._leaving) {
        if (state && state.mode === 'trigger-watch') return;
        if (!state || !state.lifecycle || state.lifecycle === 'running') this._revive();
      }

      // Once frozen (lifecycle=final received), ignore further updates
      // to prevent post-completion status messages from altering the display
      if (this._frozen) return;

      // Phase 229-02 (OVERLAY-05 first-sentence guard): legacy state.stepText
      // bypasses the upstream sanitization pipeline in overlay-state.js. Route
      // it through sanitizeActionText(firstSentence(...)) so multi-sentence /
      // raw-tool-call strings cannot leak directly into the status line.
      var legacyUtils = window.FSBOverlayStateUtils;
      var overlayState = state && state.display ? state : {
        lifecycle: 'running',
        phase: state && state.phase ? state.phase : 'planning',
        display: {
          title: state && state.taskName ? String(state.taskName) : '-',
          subtitle: state && state.taskSummary ? String(state.taskSummary) : '',
          detail: state && state.stepText
            ? (legacyUtils && typeof legacyUtils.sanitizeActionText === 'function' && typeof legacyUtils.firstSentence === 'function'
                ? legacyUtils.sanitizeActionText(legacyUtils.firstSentence(String(state.stepText)))
                : String(state.stepText))
            : 'Working'
        },
        progress: state && state.progress !== undefined
          ? {
              mode: 'determinate',
              percent: Math.min(100, Math.max(0, Math.round(Number(state.progress) || 0))),
              label: Math.round(Number(state.progress) || 0) + '%',
              eta: state && state.eta ? String(state.eta) : ''
            }
          : {
              mode: 'indeterminate',
              percent: null,
              label: (function() {
                var utils = window.FSBOverlayStateUtils;
                var phase = state && state.phase ? state.phase : 'planning';
                return (utils && typeof utils.humanizeOverlayPhase === 'function')
                  ? utils.humanizeOverlayPhase(phase)
                  : 'Working';
              })(),
              eta: ''
            }
      };

      // Timer lifecycle (D-04, D-05): the elapsed time starts on the first update.
      if (!this._startTime) {
        this._startTime = performance.now();
        this._frozen = false;
        // Phase 229-01 (OVERLAY-03): reset monotonic floor for new session.
        this._lastVisiblePercent = 0;
        this._setTime('0:00');
        this._startTimerLoop();
      }

      var utils = window.FSBOverlayStateUtils;
      var phaseLabel = utils && typeof utils.humanizeOverlayPhase === 'function'
        ? utils.humanizeOverlayPhase(overlayState.phase)
        : (overlayState.phase || 'Working');
      var display = overlayState.display || {};
      var progress = overlayState.progress || { mode: 'indeterminate', label: phaseLabel };
      var v = this._view;
      var isFinal = overlayState.lifecycle === 'final';
      var result = overlayState.result;
      var isGuarded = !!overlayState.guarded;
      var isCalling = overlayState.phase === 'calling';
      var isTriggerWatch = overlayState.phase === 'trigger-watch' || overlayState.mode === 'trigger-watch';

      var previousTone = v.tone;
      v.phaseTone = isFinal
        ? (result === 'error' ? 'error' : result === 'partial' ? 'partial' : result === 'stopped' ? 'stopped' : 'done')
        : isGuarded ? 'guarded'
        : overlayState.reconnecting ? 'waiting'
        : isCalling ? 'calling'
        : isTriggerWatch ? 'watching'
        : PILL_ACTING_PHASES[overlayState.phase] ? 'acting'
        : 'thinking';
      v.tone = this._effectiveTone();

      // Who is driving: the MCP client's label, left out for FSB's own autopilot.
      // The agent id is kept for the hover row.
      var clientLabel = overlayState.clientLabel ? String(overlayState.clientLabel).trim() : '';
      var name = /^(fsb\s*)?autopilot$/i.test(clientLabel) ? '' : clientLabel;
      if (name !== v.name) this._setName(name);
      v.agentId = overlayState.agentIdShort ? String(overlayState.agentIdShort).trim() : '';
      this._setText('.pl-who', v.agentId);

      // The third row opens for something the status line cannot carry.
      var capability = overlayState.capability || null;
      v.kind = null;
      if (isGuarded && capability && capability.noteText) v.kind = 'guard';
      else if (!isGuarded && isCalling && capability && capability.chipText) v.kind = 'cap';
      if (capability) {
        this._setText('.pl-slug', capability.chipText || '');
        var tagEl = this._setText('.pl-tag', capability.readinessLabel || '');
        if (tagEl) {
          tagEl.classList.remove('ready', 'guarded');
          if (capability.readinessClass) tagEl.classList.add(capability.readinessClass);
        }
        this._setText('.pl-note', capability.noteText || '');
      }

      // A known total fills the track; the sweep and the end states use it otherwise.
      var fill = this.container.querySelector('.pl-fill');
      var determinate = !isFinal && !isTriggerWatch && progress.mode === 'determinate'
        && progress.percent !== null && progress.percent !== undefined;
      var count = '';
      if (determinate) {
        // Phase 229-01 (OVERLAY-03): monotonic clamp -- never let the fill visibly retreat.
        var clampedPercent = Math.max(this._lastVisiblePercent || 0, Number(progress.percent) || 0);
        this._lastVisiblePercent = clampedPercent;
        v.percent = clampedPercent;
        if (fill) fill.style.transform = 'scaleX(' + (clampedPercent / 100) + ')';
        if (this._paint) this._paint.last.fill = fill ? fill.style.transform : undefined;
        if (progress.label && /\d/.test(progress.label)) count = String(progress.label);
      } else {
        v.percent = null;
        if (fill && !(this._paint && this._paint.last.fill && this._paint.last.fill.indexOf('translateX') === 0)) {
          fill.style.transform = '';
          if (this._paint) this._paint.last.fill = '';
        }
      }

      // Phase 229-02 (OVERLAY-05): suppress generic 'thinking-class' phase
      // labels in detail when session elapsed < 1s. Avoids the 'Thinking...'
      // / 'Planning...' flash on fast turns. Only suppresses when detail is
      // the generic placeholder ('Working' or the phase label) -- real status
      // text (e.g. AI summary 'Reviewing search results') flows through.
      var elapsedMs = this._startTime ? (performance.now() - this._startTime) : 0;
      var isThinking = utils && typeof utils.isThinkingPhase === 'function'
        && utils.isThinkingPhase(overlayState.phase);
      var detailIsGeneric = !display.detail
        || display.detail === 'Working'
        || display.detail === phaseLabel;
      var suppressDetail = isThinking && detailIsGeneric && elapsedMs < 1000;
      var detail = suppressDetail ? '' : (display.detail || 'Working');
      if (isFinal && v.phaseTone === 'done') detail = 'Done';

      // A new status opens the pill again; the fold is armed once it is written.
      if (detail !== this._lastDetail || v.tone !== previousTone) {
        this._folded = false;
        this._clearFold();
      }
      this._lastDetail = detail;
      this._foldDelay = isTriggerWatch ? PILL_WATCH_FOLD_MS : PILL_FOLD_AFTER_MS;

      // Phase 229-01 (OVERLAY-01): debounce text writes (flushes immediately on final).
      this._scheduleTextWrite({ detail: detail, count: count }, isFinal);

      // Completion freeze (D-08, D-09, D-10): the timer stops, the track fills,
      // and after the hold the pill leaves.
      if (isFinal && !this._frozen) {
        this._frozen = true;
        this._stopTimerLoop();
        if (this._startTime) this._setTime(this._formatElapsed(performance.now() - this._startTime));
        this._clearFold();
        this._folded = false;
        this._peek = false;
        var self = this;
        if (this._autoHideTimer !== null) clearTimeout(this._autoHideTimer);
        this._autoHideTimer = setTimeout(function() {
          self._autoHideTimer = null;
          self.dismiss();
        }, PILL_FINAL_HOLD_MS);
      }

      this._render();
      this._paintMotion(Date.now());
    }

    /**
     * The toolbar icon's current motion for this tab: { form, startedAt }, or
     * null when the icon is idle. The pill plays it from the same start time.
     */
    setMotion(motion) {
      var next = motion && PILL_FORMS[motion.form] && Number.isFinite(Number(motion.startedAt))
        ? { form: motion.form, startedAt: Number(motion.startedAt) }
        : null;
      var wasRing = !!(this._motion && this._motion.form === 'ring');
      this._motion = next;
      if (!this.container) return;
      if (next && next.form === 'ring') this._clearFold();
      else if (wasRing) this._armFold();
      this._paintMotion(Date.now());
    }

    /**
     * An action is running on this page (true) or has just ended (false). The
     * status stays open while it runs and folds a little after it ends.
     */
    noteAction(active) {
      this._actionInFlight = !!active;
      if (!this.container || this._frozen) return;
      var v = this._view;
      var tone = this._effectiveTone();
      if (tone !== v.tone) {
        v.tone = tone;
        this._render();
      }
      if (active) this._clearFold();
      else this._armFold();
    }

    /**
     * Show the overlay: re-promote it so it stays above newly opened popovers.
     */
    show() {
      // Hiding a popover or reparenting its host releases pointer capture, and
      // takes the focus from the text box.
      if (this.placement?.drag || this._bar) return;
      if (this.host && this.host.parentNode) {
        if (this._inTopLayer) {
          raiseInTopLayer(this.host);
        } else {
          // Fallback: Re-append to ensure we're last in DOM (wins z-index ties)
          document.documentElement.appendChild(this.host);
        }
      }
    }

    hide() {
      this.dismiss();
    }

    /**
     * Leave: the spawn run backwards. The status folds, the pill draws back to
     * the seed and lifts away, then it is removed. The bar leaves in one beat.
     */
    dismiss() {
      if (!this.container || this._leaving || this._pinned) return;
      this._clearBeats();
      this._clearFold();
      if (this._autoHideTimer !== null) {
        clearTimeout(this._autoHideTimer);
        this._autoHideTimer = null;
      }
      this._reduced = pillReducedMotion();
      if (this._reduced) {
        this.destroy();
        return;
      }
      var self = this;
      this._peek = false;
      if (this._bar) {
        this._leaving = 3;
        this._render();
        this._autoDestroyTimer = setTimeout(function () {
          self._autoDestroyTimer = null;
          self.destroy();
        }, PILL_QUICK_EXIT_MS);
        return;
      }
      this._leaving = 1;
      this._render();
      this._beat(PILL_EXIT_BEATS[0], function () { self._leaving = 2; self._render(); });
      this._beat(PILL_EXIT_BEATS[1], function () { self._leaving = 3; self._render(); });
      if (this._autoDestroyTimer !== null) clearTimeout(this._autoDestroyTimer);
      this._autoDestroyTimer = setTimeout(function () {
        self._autoDestroyTimer = null;
        self.destroy();
      }, PILL_EXIT_BEATS[2]);
    }

    /**
     * A new session takes over a pill that finished or is leaving: keep the
     * host, morph back to the full shape, and start the timer again.
     */
    reset() {
      if (!this.container) return;
      this._revive();
      this._render();
    }

    _revive() {
      this._clearBeats();
      this._clearFold();
      if (this._autoHideTimer !== null) {
        clearTimeout(this._autoHideTimer);
        this._autoHideTimer = null;
      }
      if (this._autoDestroyTimer !== null) {
        clearTimeout(this._autoDestroyTimer);
        this._autoDestroyTimer = null;
      }
      if (this._textDebounceTimer !== null) {
        clearTimeout(this._textDebounceTimer);
        this._textDebounceTimer = null;
      }
      this._leaving = 0;
      this._stage = 2;
      this._frozen = false;
      this._folded = false;
      this._startTime = null;
      this._pendingDisplay = null;
      this._lastTextWriteAt = 0;
      this._lastVisiblePercent = 0;
      this._lastDetail = null;
    }

    /**
     * Remove the pill from the page at once (page unload, port disconnect).
     */
    destroy() {
      this.placement?.destroy();
      this.placement = null;
      this._stopTimerLoop();
      this._clearBeats();
      this._clearFold();
      this._trackPointer(false);
      if (this._autoHideTimer !== null) {
        clearTimeout(this._autoHideTimer);
        this._autoHideTimer = null;
      }
      if (this._autoDestroyTimer !== null) {
        clearTimeout(this._autoDestroyTimer);
        this._autoDestroyTimer = null;
      }
      // Phase 229-01: clear cadence/stability state so a re-created overlay starts clean.
      if (this._textDebounceTimer !== null) {
        clearTimeout(this._textDebounceTimer);
        this._textDebounceTimer = null;
      }
      this._pendingDisplay = null;
      this._lastTextWriteAt = 0;
      this._lastVisiblePercent = 0;
      this._startTime = null;
      this._frozen = false;
      this._stage = 2;
      this._leaving = 0;
      this._folded = false;
      this._bar = null;
      this._pinned = false;
      this._voice = null;
      this._said = '';
      this._unlocked = false;
      this._fieldH = PILL_FIELD_HEIGHT;
      this._peek = false;
      this._actionInFlight = false;
      this._shownEnglish = null;
      this._lastDetail = null;
      this._lastArea = 0;
      if (this._styledAreaRAF !== null) {
        cancelAnimationFrame(this._styledAreaRAF);
        this._styledAreaRAF = null;
      }
      this._styledArea = 0;
      this._paint = null;
      this._view = this._freshView();
      if (this.host) {
        demoteFromTopLayer(this.host);
        this.host.remove();
        this.host = null;
        this.shadow = null;
        this.container = null;
        this._inTopLayer = false;
      }
    }
  }

  const REPLAY_PLAYER_HIDE_DELAY_MS = 3000;
  const REPLAY_PLAYER_FADE_MS = 200;
  const REPLAY_PLAYER_SPEEDS = Object.freeze([0.5, 1, 2, 4, 8]);

  /**
   * ReplayPlayerOverlay - Bottom-center, video-style replay controls.
   *
   * This deliberately owns a separate top-layer host from ProgressOverlay so
   * replay controls never expand or interfere with the ordinary task-status
   * card. During playback the controls collapse after three seconds of pointer
   * inactivity, leaving only a non-interactive progress rail visible.
   */
  class ReplayPlayerOverlay {
    constructor() {
      this.host = null;
      this.shadow = null;
      this.container = null;
      this._inTopLayer = false;
      this._replayState = null;
      this._lifecycle = 'running';
      this._scrubbing = false;
      this._hovered = false;
      this._focusWithin = false;
      this._controlsVisible = true;
      this._autoHideTimer = null;
      this._terminalHideTimer = null;
      this._terminalDestroyTimer = null;
      this._clockRafId = null;
      this._clockAnchorAt = 0;
      this._clockAnchorPositionMs = 0;
      this._clockPositionMs = 0;
      this._pendingSpeed = null;
      this._listenersAttached = false;
      this._handleDocumentPointerMove = this._handleDocumentPointerMove.bind(this);
      this._handleDocumentPointerDown = this._handleDocumentPointerDown.bind(this);
    }

    _formatElapsed(ms) {
      var totalSeconds = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
      var minutes = Math.floor(totalSeconds / 60);
      var seconds = totalSeconds % 60;
      return minutes + ':' + (seconds < 10 ? '0' : '') + seconds;
    }

    _normalizeSpeed(value) {
      var speed = Number(value);
      return REPLAY_PLAYER_SPEEDS.includes(speed) ? speed : 2;
    }

    _speedLabel(value) {
      var speed = this._normalizeSpeed(value);
      return speed === 0.5 ? '\u00BD\u00D7' : speed + '\u00D7';
    }

    _nextSpeed(value) {
      var speed = this._normalizeSpeed(value);
      var index = REPLAY_PLAYER_SPEEDS.indexOf(speed);
      return REPLAY_PLAYER_SPEEDS[(index + 1) % REPLAY_PLAYER_SPEEDS.length];
    }

    _renderSpeed(value) {
      if (!this.container) return;
      var speed = this._normalizeSpeed(value);
      var label = this._speedLabel(speed);
      var nextLabel = this._speedLabel(this._nextSpeed(speed));
      var button = this.container.querySelector('.fsb-replay-speed');
      if (!button) return;
      button.textContent = label;
      writeKeyed(button, 'entry_replay_speed', 'Replay speed $SPEED$. Activate to change to $NEXT$', { speed: label, next: nextLabel }, 'aria-label');
      writeKeyed(button, 'entry_replay_speed_title', 'Replay speed: $SPEED$ (click to change)', { speed: label }, 'title');
    }

    _isTerminal(replay, lifecycle) {
      if (lifecycle === 'final') return true;
      return !!replay && (replay.status === 'completed' || replay.status === 'stopped' || replay.status === 'failed');
    }

    _shouldAutoHide() {
      return !!this._replayState &&
        this._lifecycle !== 'final' &&
        this._replayState.status === 'playing' &&
        !this._scrubbing &&
        !this._hovered &&
        !this._focusWithin;
    }

    _clearAutoHideTimer() {
      if (this._autoHideTimer !== null) {
        clearTimeout(this._autoHideTimer);
        this._autoHideTimer = null;
      }
    }

    _setControlsVisible(visible) {
      this._controlsVisible = visible !== false;
      if (this.container) {
        this.container.classList.toggle('controls-hidden', !this._controlsVisible);
        FSB.setPillObstacle('replay', this._controlsVisible ? this.container : this.container.querySelector('.fsb-replay-minimal-track'));
      }
    }

    _scheduleAutoHide(reset) {
      if (!this._shouldAutoHide()) {
        this._clearAutoHideTimer();
        this._setControlsVisible(true);
        return;
      }
      if (this._autoHideTimer !== null) {
        if (!reset) return;
        this._clearAutoHideTimer();
      }
      if (!this._controlsVisible) return;
      var self = this;
      this._autoHideTimer = setTimeout(function() {
        self._autoHideTimer = null;
        if (self._shouldAutoHide()) self._setControlsVisible(false);
      }, REPLAY_PLAYER_HIDE_DELAY_MS);
    }

    _cancelTerminalRemoval() {
      if (this._terminalHideTimer !== null) {
        clearTimeout(this._terminalHideTimer);
        this._terminalHideTimer = null;
      }
      if (this._terminalDestroyTimer !== null) {
        clearTimeout(this._terminalDestroyTimer);
        this._terminalDestroyTimer = null;
      }
      if (this.container) this.container.classList.remove('terminal-hidden');
    }

    _scheduleTerminalRemoval() {
      this._clearAutoHideTimer();
      this._setControlsVisible(true);
      if (this._terminalHideTimer !== null) return;
      var self = this;
      this._terminalHideTimer = setTimeout(function() {
        self._terminalHideTimer = null;
        if (self.container) self.container.classList.add('terminal-hidden');
        var reducedMotion = false;
        try {
          reducedMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
        } catch (_error) { /* default to the short fade */ }
        self._terminalDestroyTimer = setTimeout(function() {
          self._terminalDestroyTimer = null;
          self.destroy();
        }, reducedMotion ? 0 : REPLAY_PLAYER_FADE_MS);
      }, REPLAY_PLAYER_HIDE_DELAY_MS);
    }

    _handleDocumentPointerMove() {
      if (!this.container || !this._replayState || this._isTerminal(this._replayState, this._lifecycle)) return;
      this._setControlsVisible(true);
      this._scheduleAutoHide(true);
    }

    _handleDocumentPointerDown() {
      if (!this.container || !this._replayState || this._isTerminal(this._replayState, this._lifecycle)) return;
      this._setControlsVisible(true);
      this._scheduleAutoHide(true);
    }

    _sendControl(message, errorLabel) {
      try {
        return Promise.resolve(chrome.runtime.sendMessage(message)).then((response) => {
          if (response && response.success === false) {
            throw new Error(response.error || errorLabel);
          }
          return response;
        }).catch((err) => {
          logger.error(errorLabel, { error: err && err.message });
          return null;
        });
      } catch (err) {
        logger.error(errorLabel, { error: err && err.message });
        return Promise.resolve(null);
      }
    }

    _renderPosition(positionMs, durationMs, updateScrubber) {
      if (!this.container) return;
      var duration = Math.max(0, Number(durationMs) || 0);
      var position = Math.max(0, Math.min(duration, Number(positionMs) || 0));
      var ratio = duration > 0 ? position / duration : 0;
      var fill = this.container.querySelector('.fsb-replay-progress-fill');
      var minimalFill = this.container.querySelector('.fsb-replay-minimal-fill');
      if (fill) fill.style.transform = 'scaleX(' + ratio + ')';
      if (minimalFill) minimalFill.style.transform = 'scaleX(' + ratio + ')';
      var time = this.container.querySelector('.fsb-replay-time');
      if (time) time.textContent = this._formatElapsed(position) + ' / ' + this._formatElapsed(duration);
      if (updateScrubber !== false) {
        var scrubber = this.container.querySelector('.fsb-replay-scrubber');
        if (scrubber) scrubber.value = String(position);
      }
    }

    _stopReplayClock() {
      if (this._clockRafId !== null) {
        cancelAnimationFrame(this._clockRafId);
        this._clockRafId = null;
      }
    }

    _interpolatedPosition(now) {
      var replay = this._replayState;
      if (!replay) return 0;
      var duration = Math.max(0, Number(replay.durationMs) || 0);
      var target = Math.max(
        0,
        Math.min(duration, Number(replay.interpolationTargetMs) || this._clockPositionMs)
      );
      if (replay.status !== 'playing' || this._clockAnchorAt <= 0) {
        return Math.max(0, Math.min(target, this._clockPositionMs));
      }
      var at = Number.isFinite(now) ? now : performance.now();
      var elapsed = Math.max(0, at - this._clockAnchorAt);
      return Math.max(0, Math.min(
        target,
        this._clockAnchorPositionMs + (elapsed * this._normalizeSpeed(replay.speed))
      ));
    }

    _startReplayClock() {
      this._stopReplayClock();
      if (!this._replayState || this._replayState.status !== 'playing' ||
          this._isTerminal(this._replayState, this._lifecycle)) return;
      var self = this;
      function tick(now) {
        self._clockRafId = null;
        if (!self._replayState || self._replayState.status !== 'playing' ||
            self._isTerminal(self._replayState, self._lifecycle)) return;
        self._clockPositionMs = self._interpolatedPosition(now);
        if (!self._scrubbing) {
          self._renderPosition(self._clockPositionMs, self._replayState.durationMs, true);
        }
        var interpolationTarget = Math.max(
          self._clockPositionMs,
          Math.min(
            Number(self._replayState.durationMs) || 0,
            Number(self._replayState.interpolationTargetMs) || self._clockPositionMs
          )
        );
        if (self._clockPositionMs < interpolationTarget) {
          self._clockRafId = requestAnimationFrame(tick);
        }
      }
      this._clockRafId = requestAnimationFrame(tick);
    }

    create() {
      if (this.host) return;

      this.host = document.createElement('div');
      this.host.id = 'fsb-replay-player-host';
      this.host.setAttribute('data-fsb-overlay', 'true');
      this.host.setAttribute('data-fsb-overlay-role', 'replay-player-host');
      this.host.style.cssText = `
      all: initial !important;
      display: block !important;
      position: fixed !important;
      inset: auto !important;
      left: 50% !important;
      bottom: max(16px, env(safe-area-inset-bottom)) !important;
      width: min(560px, calc(100vw - 32px)) !important;
      transform: translateX(-50%) !important;
      z-index: 2147483647 !important;
      pointer-events: none !important;
      margin: 0 !important;
      padding: 0 !important;
      border: none !important;
      background: none !important;
    `;

      this.shadow = this.host.attachShadow({ mode: 'open' });
      const style = document.createElement('style');
      style.textContent = `
      :host {
        display: block !important;
      }

      * {
        box-sizing: border-box;
        margin: 0;
        padding: 0;
        font: inherit;
        color: inherit;
      }

      .fsb-replay-shell {
        position: relative;
        width: 100%;
        color: #ffffff;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        opacity: 1;
        pointer-events: auto;
        transition: opacity 0.2s ease-out;
      }

      .fsb-replay-controls {
        display: grid;
        grid-template-columns: 32px auto minmax(80px, 1fr) 54px;
        align-items: center;
        gap: 9px;
        min-height: 44px;
        padding: 7px 9px;
        border: 1px solid rgba(255, 140, 0, 0.32);
        border-radius: 12px;
        background: rgba(8, 8, 8, 0.94);
        box-shadow: 0 8px 28px rgba(0, 0, 0, 0.42);
        opacity: 1;
        transform: translateY(0);
        pointer-events: auto;
        transition: opacity 0.18s ease-out, transform 0.18s ease-out;
        backdrop-filter: blur(10px);
      }

      .fsb-replay-toggle {
        width: 30px;
        height: 30px;
        border: 1px solid rgba(255, 140, 0, 0.48);
        border-radius: 50%;
        background: rgba(255, 140, 0, 0.14);
        color: #FF9F2E;
        cursor: pointer;
        font-size: 12px;
        line-height: 1;
        transition: background 0.15s ease-out, border-color 0.15s ease-out;
      }

      .fsb-replay-toggle:hover:not(:disabled),
      .fsb-replay-toggle:focus-visible {
        border-color: rgba(255, 159, 46, 0.78);
        background: rgba(255, 140, 0, 0.25);
        outline: none;
      }

      .fsb-replay-time {
        min-width: 64px;
        color: rgba(255, 255, 255, 0.7);
        font-size: 10px;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }

      .fsb-replay-timeline {
        position: relative;
        min-width: 0;
        height: 18px;
      }

      .fsb-replay-progress-track,
      .fsb-replay-minimal-track {
        position: absolute;
        left: 0;
        right: 0;
        top: 50%;
        height: 3px;
        overflow: hidden;
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.2);
        transform: translateY(-50%);
      }

      .fsb-replay-progress-fill,
      .fsb-replay-minimal-fill {
        width: 100%;
        height: 100%;
        border-radius: inherit;
        background: #FF8C00;
        transform: scaleX(0);
        transform-origin: left center;
      }

      .fsb-replay-scrubber {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 18px;
        appearance: none;
        -webkit-appearance: none;
        border: 0;
        outline: 0;
        background: transparent;
        cursor: ew-resize;
      }

      .fsb-replay-scrubber::-webkit-slider-runnable-track {
        height: 3px;
        background: transparent;
      }

      .fsb-replay-scrubber::-webkit-slider-thumb {
        width: 10px;
        height: 10px;
        margin-top: -3.5px;
        appearance: none;
        -webkit-appearance: none;
        border: 1px solid rgba(255, 255, 255, 0.72);
        border-radius: 50%;
        background: #FF9F2E;
        box-shadow: 0 1px 4px rgba(0, 0, 0, 0.5);
        opacity: 0;
        transition: opacity 0.12s ease-out;
      }

      .fsb-replay-timeline:hover .fsb-replay-scrubber::-webkit-slider-thumb,
      .fsb-replay-scrubber:focus-visible::-webkit-slider-thumb {
        opacity: 1;
      }

      .fsb-replay-speed {
        width: 54px;
        height: 28px;
        border: 1px solid rgba(255, 255, 255, 0.16);
        border-radius: 999px;
        outline: 0;
        background: rgba(255, 255, 255, 0.07);
        color: rgba(255, 255, 255, 0.9);
        padding: 0 10px;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        font-size: 10px;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
        transition: background 0.15s ease-out, border-color 0.15s ease-out, color 0.15s ease-out;
      }

      .fsb-replay-speed:hover:not(:disabled),
      .fsb-replay-speed:focus-visible {
        border-color: rgba(255, 159, 46, 0.78);
        background: rgba(255, 140, 0, 0.16);
        color: #FFB45C;
      }

      .fsb-replay-toggle:disabled,
      .fsb-replay-scrubber:disabled,
      .fsb-replay-speed:disabled {
        cursor: default;
        opacity: 0.45;
      }

      .fsb-replay-minimal-track {
        left: 8px;
        right: 8px;
        opacity: 0;
        pointer-events: none;
        transition: opacity 0.18s ease-out;
      }

      .fsb-replay-shell.controls-hidden {
        pointer-events: none;
      }

      .fsb-replay-shell.controls-hidden .fsb-replay-controls {
        opacity: 0;
        transform: translateY(6px);
        pointer-events: none;
      }

      .fsb-replay-shell.controls-hidden .fsb-replay-minimal-track {
        opacity: 1;
      }

      .fsb-replay-shell.terminal-hidden {
        opacity: 0;
        pointer-events: none;
      }

      @media (max-width: 430px) {
        .fsb-replay-controls {
          grid-template-columns: 32px minmax(80px, 1fr) 54px;
        }

        .fsb-replay-time {
          display: none;
        }
      }

      @media (prefers-reduced-motion: reduce) {
        .fsb-replay-shell,
        .fsb-replay-controls,
        .fsb-replay-minimal-track,
        .fsb-replay-toggle,
        .fsb-replay-scrubber::-webkit-slider-thumb {
          transition: none !important;
        }
      }
    `;
      this.shadow.appendChild(style);

      this.container = document.createElement('div');
      this.container.className = 'fsb-replay-shell';
      this.container.setAttribute('role', 'group');
      this.container.setAttribute('aria-label', ov('entry_replay_controls', 'Replay controls'));
      this.container.innerHTML = `
      <div class="fsb-replay-controls">
        <button type="button" class="fsb-replay-toggle" aria-label="${ov('entry_pause_replay', 'Pause replay')}">&#10074;&#10074;</button>
        <span class="fsb-replay-time">0:00 / 0:00</span>
        <div class="fsb-replay-timeline">
          <div class="fsb-replay-progress-track" aria-hidden="true">
            <div class="fsb-replay-progress-fill"></div>
          </div>
          <input class="fsb-replay-scrubber" type="range" min="0" max="1" value="0" step="100" aria-label="${ov('entry_replay_position', 'Replay position, forward seek only')}" title="${ov('entry_seek_forward', 'Seek forward through the replay')}">
        </div>
        <button type="button" class="fsb-replay-speed" aria-label="${ov('entry_replay_speed', 'Replay speed $SPEED$. Activate to change to $NEXT$', { speed: '2\u00D7', next: '4\u00D7' })}" title="${ov('entry_replay_speed_title', 'Replay speed: $SPEED$ (click to change)', { speed: '2\u00D7' })}">2\u00D7</button>
      </div>
      <div class="fsb-replay-minimal-track" aria-hidden="true">
        <div class="fsb-replay-minimal-fill"></div>
      </div>
    `;

      const replayToggle = this.container.querySelector('.fsb-replay-toggle');
      replayToggle.addEventListener('click', (event) => {
        event.stopPropagation();
        var replay = this._replayState;
        if (!replay || replay.status === 'decision' || this._isTerminal(replay, this._lifecycle)) return;
        this._setControlsVisible(true);
        this._scheduleAutoHide(true);
        this._sendControl({
          action: 'controlReplay',
          sessionId: replay.sessionId,
          command: replay.status === 'paused' ? 'play' : 'pause'
        }, 'Replay play/pause failed');
      });

      const replayScrubber = this.container.querySelector('.fsb-replay-scrubber');
      replayScrubber.addEventListener('pointerdown', (event) => {
        event.stopPropagation();
        this._scrubbing = true;
        this._setControlsVisible(true);
        this._clearAutoHideTimer();
      });
      replayScrubber.addEventListener('input', (event) => {
        event.stopPropagation();
        this._scrubbing = true;
        if (this._replayState) {
          this._renderPosition(Number(replayScrubber.value) || 0, this._replayState.durationMs || 0, false);
        }
      });
      replayScrubber.addEventListener('change', (event) => {
        event.stopPropagation();
        var replay = this._replayState;
        var positionMs = Number(replayScrubber.value) || 0;
        this._scrubbing = false;
        if (!replay) return;
        var currentPosition = this._interpolatedPosition();
        if (positionMs < currentPosition) {
          this._clockPositionMs = currentPosition;
          this._renderPosition(currentPosition, replay.durationMs, true);
          this._scheduleAutoHide(true);
          return;
        }
        this._sendControl({
          action: 'controlReplay',
          sessionId: replay.sessionId,
          command: 'seek',
          positionMs: positionMs
        }, 'Replay seek failed');
        this._scheduleAutoHide(true);
      });
      replayScrubber.addEventListener('blur', () => {
        this._scrubbing = false;
        if (this._replayState) {
          this._clockPositionMs = this._interpolatedPosition();
          this._renderPosition(this._clockPositionMs, this._replayState.durationMs, true);
        }
        this._scheduleAutoHide(true);
      });

      const replaySpeed = this.container.querySelector('.fsb-replay-speed');
      replaySpeed.addEventListener('click', (event) => {
        event.stopPropagation();
        var replay = this._replayState;
        if (!replay || replay.status === 'decision' || this._isTerminal(replay, this._lifecycle)) return;
        var currentSpeed = this._pendingSpeed === null
          ? this._normalizeSpeed(replay.speed)
          : this._pendingSpeed;
        var nextSpeed = this._nextSpeed(currentSpeed);
        this._pendingSpeed = nextSpeed;
        this._renderSpeed(nextSpeed);
        var self = this;
        this._sendControl({
          action: 'controlReplay',
          sessionId: replay.sessionId,
          command: 'setSpeed',
          speed: nextSpeed
        }, 'Replay speed change failed').then(function(response) {
          if (!self.container || !self._replayState ||
              self._replayState.sessionId !== replay.sessionId || self._pendingSpeed !== nextSpeed) return;
          if (response && response.playback) {
            var committedSpeed = self._normalizeSpeed(response.playback.speed);
            self._pendingSpeed = null;
            self._renderSpeed(committedSpeed);
          } else if (response === null) {
            self._pendingSpeed = null;
            self._renderSpeed(self._replayState && self._replayState.speed);
          }
        });
        this._scheduleAutoHide(true);
      });

      this.container.addEventListener('pointerenter', () => {
        this._hovered = true;
        this._setControlsVisible(true);
        this._clearAutoHideTimer();
      });
      this.container.addEventListener('pointerleave', () => {
        this._hovered = false;
        this._scheduleAutoHide(true);
      });
      this.container.addEventListener('focusin', () => {
        this._focusWithin = true;
        this._setControlsVisible(true);
        this._clearAutoHideTimer();
      });
      this.container.addEventListener('focusout', (event) => {
        this._focusWithin = !!(event.relatedTarget && this.container && this.container.contains(event.relatedTarget));
        this._scheduleAutoHide(true);
      });
      this.container.addEventListener('keydown', () => {
        this._setControlsVisible(true);
        this._scheduleAutoHide(true);
      });

      this.shadow.appendChild(this.container);
      watchChrome(this.container);
      document.addEventListener('pointermove', this._handleDocumentPointerMove, { passive: true });
      document.addEventListener('pointerdown', this._handleDocumentPointerDown, { passive: true });
      this._listenersAttached = true;

      this._inTopLayer = promoteToTopLayer(this.host);
      if (!this._inTopLayer) document.documentElement.appendChild(this.host);
    }

    update(replay, lifecycle) {
      if (!replay) {
        this.destroy();
        return;
      }
      this.create();

      var previous = this._replayState;
      var isNewSession = !previous || previous.sessionId !== replay.sessionId;
      var statusChanged = !previous || previous.status !== replay.status;
      this._replayState = replay;
      this._lifecycle = lifecycle || 'running';
      var terminal = this._isTerminal(replay, this._lifecycle);
      var awaitingDecision = replay.status === 'decision';
      if (isNewSession || terminal || awaitingDecision) this._pendingSpeed = null;
      this._clockPositionMs = Math.max(
        0,
        Math.min(Number(replay.durationMs) || 0, Number(replay.positionMs) || 0)
      );
      this._clockAnchorPositionMs = this._clockPositionMs;
      this._clockAnchorAt = performance.now();

      if (isNewSession || !terminal) this._cancelTerminalRemoval();
      this.container.classList.toggle('terminal', terminal);

      var toggle = this.container.querySelector('.fsb-replay-toggle');
      var showPlay = replay.status === 'paused' || awaitingDecision;
      toggle.textContent = showPlay ? '\u25B6' : '\u2161';
      toggle.setAttribute('aria-label', showPlay ? ov('entry_play_replay', 'Play replay') : ov('entry_pause_replay', 'Pause replay'));
      toggle.disabled = terminal || awaitingDecision;

      var scrubber = this.container.querySelector('.fsb-replay-scrubber');
      scrubber.max = String(Math.max(1, replay.durationMs || 0));
      scrubber.step = String(Math.max(1, Math.min(250, Math.round((replay.durationMs || 1) / 100))));
      scrubber.disabled = terminal || awaitingDecision;
      if (!this._scrubbing) this._renderPosition(this._clockPositionMs, replay.durationMs, true);

      var speed = this.container.querySelector('.fsb-replay-speed');
      var authoritativeSpeed = this._normalizeSpeed(replay.speed);
      if (this._pendingSpeed === authoritativeSpeed) this._pendingSpeed = null;
      this._renderSpeed(this._pendingSpeed === null ? authoritativeSpeed : this._pendingSpeed);
      speed.disabled = terminal || awaitingDecision;

      if (terminal) {
        this._stopReplayClock();
        this._scheduleTerminalRemoval();
      } else if (replay.status !== 'playing') {
        this._stopReplayClock();
        this._clearAutoHideTimer();
        this._setControlsVisible(true);
      } else {
        this._startReplayClock();
        if (isNewSession || statusChanged) this._setControlsVisible(true);
        this._scheduleAutoHide(false);
      }
    }

    show() {
      if (!this.host || !this.host.parentNode) return;
      if (this._inTopLayer) {
        raiseInTopLayer(this.host);
      } else {
        document.documentElement.appendChild(this.host);
      }
    }

    destroy() {
      FSB.setPillObstacle('replay', null);
      this._stopReplayClock();
      this._clearAutoHideTimer();
      this._cancelTerminalRemoval();
      if (this._listenersAttached) {
        document.removeEventListener('pointermove', this._handleDocumentPointerMove);
        document.removeEventListener('pointerdown', this._handleDocumentPointerDown);
        this._listenersAttached = false;
      }
      if (this.host) {
        demoteFromTopLayer(this.host);
        this.host.remove();
      }
      this.host = null;
      this.shadow = null;
      this.container = null;
      this._inTopLayer = false;
      this._replayState = null;
      this._lifecycle = 'running';
      this._scrubbing = false;
      this._hovered = false;
      this._focusWithin = false;
      this._controlsVisible = true;
      this._clockAnchorAt = 0;
      this._clockAnchorPositionMs = 0;
      this._clockPositionMs = 0;
      this._pendingSpeed = null;
    }
  }

  // Singleton instance for progress overlay
  const progressOverlay = new ProgressOverlay();
  const replayPlayerOverlay = new ReplayPlayerOverlay();

  // The top layer has no z-index: the host promoted last paints on top. The edge
  // glow and the target highlight call this after they promote themselves, so
  // the status pill and the replay controls stay above them.
  function raiseStatusChrome() {
    try { progressOverlay.show(); } catch (e) { /* non-blocking */ }
    try { replayPlayerOverlay.show(); } catch (e) { /* non-blocking */ }
  }

  // Persist the last action-specific status text so thinking phases can reuse it
  // (shared state -- attached to FSB namespace below)
  let lastActionStatusText = null;

  /**
   * ViewportGlow - Full-viewport border glow indicating AI activity state
   *
   * Uses Shadow DOM for style isolation. A single requestAnimationFrame loop
   * drives one continuous light bead clockwise around the viewport border,
   * with perimeter-proportional timing so the bead moves at uniform speed
   * regardless of aspect ratio. Four color states:
   * - 'thinking' (orange/amber): AI analyzing page or planning actions (6s cycle)
   * - 'acting' (orange/red): Executing actions on the page (4s cycle)
   * - 'watching' (orange): a trigger watch is armed (5s cycle)
   * - 'calling' (violet): a capability call is in flight (4s cycle)
   * It fades in when it appears and out when dismissed, so it arrives and
   * leaves with the status pill instead of cutting in and off.
   */
  const VIEWPORT_GLOW_FADE_OUT_MS = 500;

  class ViewportGlow {
    constructor() {
      this.host = null;
      this.shadow = null;
      this.state = null; // 'thinking' | 'acting' | 'watching' | 'calling'
      this._rafId = null;
      this._startTime = null;
      this._bars = null; // cached DOM references: { top, right, bottom, left }
      this._fadeTimer = null;
      this._motionPreference = null;
      this._onMotionPreferenceChange = () => this._startAnimation();
    }

    show(state) {
      this._cancelFade();
      if (!this.host) {
        this._create();
        this.state = state;
        const root = this.shadow.querySelector('.viewport-glow-root');
        if (root) root.classList.add(`state-${state}`);
        this._motionPreference = window.matchMedia?.('(prefers-reduced-motion: reduce)');
        this._motionPreference?.addEventListener?.('change', this._onMotionPreferenceChange);
        this._startAnimation();
        return;
      }
      if (this.host.parentNode) {
        if (this._inTopLayer) {
          raiseInTopLayer(this.host);
        } else {
          // Fallback: Re-append to ensure we're last in DOM (wins z-index ties)
          document.documentElement.appendChild(this.host);
        }
        raiseStatusChrome();
      }
      this.setState(state);
    }

    setState(state) {
      // A glow fading out stays on its way out: an action that ends after the
      // session has, changing only the speed, must not bring it back. show() does.
      if (this._fadeTimer !== null) return;
      if (!this.shadow || this.state === state) return;
      // Preserve visual position across speed change
      if (this._startTime !== null) {
        const now = performance.now();
        const oldDuration = this._getDuration();
        const elapsed = (now - this._startTime) % oldDuration;
        const progress = elapsed / oldDuration;
        this.state = state;
        const newDuration = this._getDuration();
        // Adjust start time so new duration yields the same progress
        this._startTime = now - progress * newDuration;
      } else {
        this.state = state;
      }
      const root = this.shadow.querySelector('.viewport-glow-root');
      if (root) {
        root.classList.remove('state-thinking', 'state-acting', 'state-watching', 'state-calling');
        root.classList.add(`state-${state}`);
      }
    }

    _getDuration() {
      if (this.state === 'acting') return 4000;
      if (this.state === 'watching') return 5000;
      if (this.state === 'calling') return 4000;
      return 6000;
    }

    /**
     * Calculate perimeter segment boundaries based on viewport dimensions.
     * Returns { s1, s2, s3 } where segments are:
     *   top:    [0, s1)
     *   right:  [s1, s2)
     *   bottom: [s2, s3)
     *   left:   [s3, 1)
     */
    _getSegments() {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const perim = 2 * (w + h);
      const s1 = w / perim;          // end of top
      const s2 = (w + h) / perim;    // end of right (= 0.5)
      const s3 = (2 * w + h) / perim; // end of bottom
      return { s1, s2, s3 };
    }

    /**
     * Calculate how much a bead [beadStart, beadEnd] overlaps a segment [segStart, segEnd].
     * Returns null if no overlap, or { start, end } as fractions within the segment (0-1).
     * Handles wrap-around at the 0/1 boundary.
     */
    _beadOverlap(beadStart, beadEnd, segStart, segEnd) {
      // Normalize bead into [0, 1) range -- beadEnd may exceed 1.0 for wrap
      const segLen = segEnd - segStart;
      if (segLen <= 0) return null;

      // Check two ranges: the bead itself, and the wrapped portion (if any)
      const ranges = [{ s: beadStart, e: beadEnd }];
      if (beadEnd > 1.0) {
        ranges.push({ s: beadStart - 1.0, e: beadEnd - 1.0 });
      }
      if (beadStart < 0) {
        ranges.push({ s: beadStart + 1.0, e: beadEnd + 1.0 });
      }

      for (const r of ranges) {
        const overlapStart = Math.max(r.s, segStart);
        const overlapEnd = Math.min(r.e, segEnd);
        if (overlapEnd > overlapStart) {
          return {
            start: (overlapStart - segStart) / segLen,
            end: (overlapEnd - segStart) / segLen
          };
        }
      }
      return null;
    }

    _startAnimation() {
      this._stopAnimation();
      if (this._motionPreference?.matches) {
        this._updateBars(0);
        return;
      }
      this._startTime = performance.now();
      const tick = (now) => {
        const duration = this._getDuration();
        const elapsed = (now - this._startTime) % duration;
        const progress = elapsed / duration;
        this._updateBars(progress);
        this._rafId = requestAnimationFrame(tick);
      };
      this._rafId = requestAnimationFrame(tick);
    }

    _stopAnimation() {
      if (this._rafId !== null) {
        cancelAnimationFrame(this._rafId);
        this._rafId = null;
      }
      this._startTime = null;
    }

    _updateBars(progress) {
      if (!this._bars) return;
      const { s1, s2, s3 } = this._getSegments();
      const beadLen = 0.12; // 12% of perimeter
      const fadeLen = 0.02; // 2% fade on each end
      const beadStart = progress;
      const beadEnd = progress + beadLen;

      // Top bar: segment [0, s1), gradient left-to-right
      this._renderBar(this._bars.top, beadStart, beadEnd, 0, s1, fadeLen, 'horizontal', false);
      // Right bar: segment [s1, s2), gradient top-to-bottom
      this._renderBar(this._bars.right, beadStart, beadEnd, s1, s2, fadeLen, 'vertical', false);
      // Bottom bar: segment [s2, s3), gradient right-to-left (reversed)
      this._renderBar(this._bars.bottom, beadStart, beadEnd, s2, s3, fadeLen, 'horizontal', true);
      // Left bar: segment [s3, 1), gradient bottom-to-top (reversed)
      this._renderBar(this._bars.left, beadStart, beadEnd, s3, 1.0, fadeLen, 'vertical', true);
    }

    _renderBar(bar, beadStart, beadEnd, segStart, segEnd, fadeLen, orientation, reversed) {
      const overlap = this._beadOverlap(beadStart, beadEnd, segStart, segEnd);
      if (!overlap) {
        bar.style.opacity = '0';
        return;
      }

      bar.style.opacity = '';  // fall back to CSS var(--glow-opacity)

      let start = overlap.start;
      let end = overlap.end;
      if (reversed) {
        const tmp = start;
        start = 1 - end;
        end = 1 - tmp;
      }

      // Convert fadeLen from perimeter-fraction to segment-fraction
      const segLen = segEnd - segStart;
      const fadeFrac = segLen > 0 ? fadeLen / segLen : 0;
      // Clamp fade so it doesn't exceed the overlap region
      const overlapLen = end - start;
      const actualFade = Math.min(fadeFrac, overlapLen / 2);

      const fadeStart = Math.max(0, start - actualFade);
      const fadeEnd = Math.min(1, end + actualFade);

      const pct = (v) => (v * 100).toFixed(2) + '%';

      if (orientation === 'horizontal') {
        bar.style.background = `linear-gradient(90deg, transparent ${pct(fadeStart)}, var(--glow-color-1) ${pct(start)}, var(--glow-color-2) ${pct(end)}, transparent ${pct(fadeEnd)})`;
      } else {
        bar.style.background = `linear-gradient(180deg, transparent ${pct(fadeStart)}, var(--glow-color-1) ${pct(start)}, var(--glow-color-2) ${pct(end)}, transparent ${pct(fadeEnd)})`;
      }
    }

    _create() {
      this.host = markOverlayElement(document.createElement('div'), 'viewport-glow-host');
      this.host.id = 'fsb-viewport-glow-host';
      // z-index kept as fallback; top-layer via Popover API is the primary mechanism
      this.host.style.cssText = 'all:initial!important;position:fixed!important;inset:0!important;z-index:2147483647!important;pointer-events:none!important;margin:0!important;padding:0!important;border:none!important;background:none!important;';

      this.shadow = this.host.attachShadow({ mode: 'closed' });

      const style = document.createElement('style');
      style.textContent = `
      /* Not !important: the host's inline all:initial!important already keeps
         page styles out, and an important :host rule outranks every outer
         rule, so screenshots could no longer hide the glow. */
      :host { all: initial; }

      @keyframes vgIn { from { opacity: 0; } }

      .viewport-glow-root {
        position: fixed;
        inset: 0;
        pointer-events: none;
        overflow: hidden;
        transition: opacity 0.5s ease;
        animation: vgIn 0.6s ease backwards;
        --glow-color-1: #ff8c00;
        --glow-color-2: #f59e0b;
        --glow-opacity: 0;
        --glow-brightness: 1.25;
        --ambient-inner: rgba(255, 140, 0, 0);
        --ambient-outer: rgba(245, 158, 11, 0);
      }

      .viewport-glow-root.state-thinking {
        --glow-color-1: #ff8c00;
        --glow-color-2: #f59e0b;
        --glow-opacity: 1;
        --glow-brightness: 1.625;
        --ambient-inner: rgba(255, 140, 0, 0.34);
        --ambient-outer: rgba(245, 158, 11, 0.17);
      }
      .viewport-glow-root.state-acting {
        --glow-color-1: #ff6600;
        --glow-color-2: #ff8c00;
        --glow-opacity: 1;
        --glow-brightness: 1.95;
        --ambient-inner: rgba(255, 140, 0, 0.51);
        --ambient-outer: rgba(255, 102, 0, 0.26);
      }
      .viewport-glow-root.state-watching {
        --glow-color-1: #ff8c00;
        --glow-color-2: #ffa500;
        --glow-opacity: 0.85;
        --glow-brightness: 1.4;
        --ambient-inner: rgba(255, 140, 0, 0.27);
        --ambient-outer: rgba(255, 166, 0, 0.13);
      }
      .viewport-glow-root.state-calling {
        --glow-color-1: #8b5cf6;
        --glow-color-2: #a78bfa;
        --glow-opacity: 1;
        --glow-brightness: 1.5;
        --ambient-inner: rgba(139, 92, 246, 0.3);
        --ambient-outer: rgba(167, 139, 250, 0.15);
      }

      /* Ambient inset glow */
      .viewport-ambient {
        position: absolute;
        inset: 0;
        box-shadow:
          inset 0 0 83px var(--ambient-inner),
          inset 0 0 166px var(--ambient-outer);
        transition: box-shadow 0.5s ease;
      }

      /* Bar elements -- JS controls background and opacity directly */
      .bar {
        position: absolute;
        opacity: 0;
        filter: blur(2px) brightness(var(--glow-brightness));
        transition: filter 0.5s ease;
        will-change: opacity, background;
      }

      .bar-top, .bar-bottom {
        left: 0; right: 0; height: 6.5px;
      }
      .bar-left, .bar-right {
        top: 0; bottom: 0; width: 6.5px;
      }

      .bar-top    { top: 0; }
      .bar-bottom { bottom: 0; }
      .bar-left   { left: 0; }
      .bar-right  { right: 0; }

      .viewport-glow-root.out { opacity: 0; }

      @media (prefers-reduced-motion: reduce) {
        .viewport-glow-root { animation: none; transition: none; }
      }
    `;
      this.shadow.appendChild(style);

      const root = document.createElement('div');
      root.className = 'viewport-glow-root';
      root.innerHTML = `
      <div class="viewport-ambient"></div>
      <div class="bar bar-top"></div>
      <div class="bar bar-right"></div>
      <div class="bar bar-bottom"></div>
      <div class="bar bar-left"></div>
    `;
      this.shadow.appendChild(root);

      // Cache bar references for rAF loop
      this._bars = {
        top: root.querySelector('.bar-top'),
        right: root.querySelector('.bar-right'),
        bottom: root.querySelector('.bar-bottom'),
        left: root.querySelector('.bar-left')
      };

      // Promote to top layer via Popover API for guaranteed rendering above all page content
      this._inTopLayer = promoteToTopLayer(this.host);
      if (!this._inTopLayer) {
        document.documentElement.appendChild(this.host);
      }
      raiseStatusChrome();
    }

    _cancelFade() {
      if (this._fadeTimer === null) return;
      clearTimeout(this._fadeTimer);
      this._fadeTimer = null;
      const root = this.shadow ? this.shadow.querySelector('.viewport-glow-root') : null;
      if (root) root.classList.remove('out');
    }

    /**
     * Fade the edge out, then remove it. A show() before the fade ends keeps it.
     */
    dismiss() {
      if (!this.host || this._fadeTimer !== null) return;
      const root = this.shadow ? this.shadow.querySelector('.viewport-glow-root') : null;
      if (!root || pillReducedMotion()) {
        this.destroy();
        return;
      }
      root.classList.add('out');
      this._fadeTimer = setTimeout(() => {
        this._fadeTimer = null;
        this.destroy();
      }, VIEWPORT_GLOW_FADE_OUT_MS);
    }

    destroy() {
      if (this._fadeTimer !== null) {
        clearTimeout(this._fadeTimer);
        this._fadeTimer = null;
      }
      this._stopAnimation();
      this._motionPreference?.removeEventListener?.('change', this._onMotionPreferenceChange);
      this._motionPreference = null;
      if (this.host) {
        demoteFromTopLayer(this.host);
        this.host.remove();
        this.host = null;
        this.shadow = null;
        this.state = null;
        this._bars = null;
        this._inTopLayer = false;
      }
    }
  }

  // Singleton instance for viewport glow
  const viewportGlow = new ViewportGlow();

  /**
   * TriggerBadge - Compact pill in the top-right viewport that tallies armed
   * trigger watchers and their fire counts. Mirrors the visual language of the
   * other overlays (Shadow DOM + Popover top-layer + orange palette) and stays
   * deliberately quiet: no animation while idle, soft fade when counts shift.
   *
   * API:
   *   show({watching, fired}) — show or update; pass {watching:0, fired:0} to fade out
   *   hide()                  — fade and remove
   *   destroy()               — synchronous teardown
   */
  class TriggerBadge {
    constructor() {
      this.host = null;
      this.shadow = null;
      this.root = null;
      this.watchingEl = null;
      this.firedEl = null;
      this.lastWatching = 0;
      this.lastFired = 0;
      this._inTopLayer = false;
    }

    _create() {
      this.host = markOverlayElement(document.createElement('div'), 'trigger-badge-host');
      this.host.id = 'fsb-trigger-badge-host';
      this.host.style.cssText = 'all:initial!important;position:fixed!important;bottom:0!important;right:0!important;z-index:2147483647!important;pointer-events:none!important;margin:0!important;padding:0!important;border:none!important;background:none!important;';

      this.shadow = this.host.attachShadow({ mode: 'closed' });

      const style = document.createElement('style');
      style.textContent = `
        /* Not !important, so screenshots can hide the badge (see ViewportGlow). */
        :host { all: initial; }
        .badge-root {
          position: fixed;
          bottom: 14px;
          right: 14px;
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 6px 10px;
          font: 500 12px/1.2 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          color: #fff5e6;
          background: rgba(20, 16, 12, 0.88);
          border: 1px solid rgba(255, 140, 0, 0.55);
          border-radius: 999px;
          box-shadow: 0 4px 16px rgba(255, 140, 0, 0.18), 0 0 0 1px rgba(255, 140, 0, 0.10);
          opacity: 0;
          transform: translateY(4px);
          transition: opacity 220ms ease-out, transform 220ms ease-out;
          pointer-events: none;
          backdrop-filter: blur(6px);
          -webkit-backdrop-filter: blur(6px);
        }
        .badge-root.visible {
          opacity: 1;
          transform: translateY(0);
        }
        .badge-dot {
          width: 7px;
          height: 7px;
          border-radius: 50%;
          background: rgba(255, 166, 0, 0.95);
          box-shadow: 0 0 8px rgba(255, 140, 0, 0.75);
          animation: fsb-trigger-badge-dot 2.4s ease-in-out infinite;
        }
        @keyframes fsb-trigger-badge-dot {
          0%, 100% { opacity: 0.55; transform: scale(1); }
          50%      { opacity: 1;    transform: scale(1.15); }
        }
        .badge-text {
          white-space: nowrap;
        }
        .badge-sep {
          opacity: 0.45;
          margin: 0 2px;
        }
        .badge-fired {
          color: rgba(255, 220, 180, 0.75);
        }
        .badge-fired.zero { display: none; }
        @media (prefers-reduced-motion: reduce) {
          .badge-root { transition: opacity 80ms linear; transform: none; }
          .badge-root.visible { transform: none; }
          .badge-dot { animation: none; opacity: 0.85; }
        }
      `;
      this.shadow.appendChild(style);

      this.root = document.createElement('div');
      this.root.className = 'badge-root';
      this.root.innerHTML = `
        <span class="badge-dot"></span>
        <span class="badge-text"><span class="badge-watching">${ov('entry_watching', '$COUNT$ watching', { count: 0 })}</span><span class="badge-sep badge-fired-sep"> · </span><span class="badge-fired zero">${ov('entry_fired', '$COUNT$ fired', { count: 0 })}</span></span>
      `;
      this.shadow.appendChild(this.root);

      this.watchingEl = this.root.querySelector('.badge-watching');
      this.firedEl = this.root.querySelector('.badge-fired');
      this.firedSepEl = this.root.querySelector('.badge-fired-sep');
      watchChrome(this.root);

      this._inTopLayer = promoteToTopLayer(this.host);
      if (!this._inTopLayer) {
        document.documentElement.appendChild(this.host);
      }
    }

    show(counts) {
      const watching = Math.max(0, Number((counts && counts.watching) || 0));
      const fired = Math.max(0, Number((counts && counts.fired) || 0));
      this.lastWatching = watching;
      this.lastFired = fired;

      if (watching === 0 && fired === 0) {
        this.hide();
        return;
      }

      if (!this.host) {
        this._create();
        requestAnimationFrame(() => {
          if (this.root) this.root.classList.add('visible');
        });
      } else {
        this.root.classList.add('visible');
      }

      FSB.setPillObstacle('trigger', this.root);
      writeKeyed(this.watchingEl, 'entry_watching', '$COUNT$ watching', { count: watching });
      if (this.firedEl) {
        writeKeyed(this.firedEl, 'entry_fired', '$COUNT$ fired', { count: fired });
        this.firedEl.classList.toggle('zero', fired === 0);
      }
      if (this.firedSepEl) {
        this.firedSepEl.style.display = fired > 0 ? '' : 'none';
      }
    }

    hide() {
      if (!this.root) {
        this.destroy();
        return;
      }
      this.root.classList.remove('visible');
      setTimeout(() => {
        if (this.lastWatching === 0 && this.lastFired === 0) {
          this.destroy();
        }
      }, 250);
    }

    destroy() {
      FSB.setPillObstacle('trigger', null);
      if (this.host) {
        try { demoteFromTopLayer(this.host); } catch (_e) { /* best-effort */ }
        try { this.host.remove(); } catch (_e) { /* best-effort */ }
      }
      this.host = null;
      this.shadow = null;
      this.root = null;
      this.watchingEl = null;
      this.firedEl = null;
      this.firedSepEl = null;
      this._inTopLayer = false;
    }
  }

  // Singleton instance for trigger badge
  const triggerBadge = new TriggerBadge();

  /**
   * ActionGlowOverlay - Animated target-aware highlight that persists during action execution
   *
   * Uses Shadow DOM for style isolation. Inline links and text-first targets
   * receive an orange text-highlight treatment, while controls and larger
   * surfaces keep a tighter pulsing outline.
   */
  class ActionGlowOverlay {
    constructor() {
      this.host = null;
      this.shadow = null;
      this.overlayRoot = null;
      this.boxOverlay = null;
      this.targetElement = null;
      this.trackingId = null;
      this.currentGeometry = null;
      this.currentMode = null;
      this._isVisible = false;
      this._pulseMode = false;
      // Phase 229-01 (OVERLAY-02): rect memoization fields.
      this._rectDirty = true;
      this._onWindowChange = null;
      this._listenersAttached = false;
    }

    /**
     * Find the nearest visually meaningful parent to highlight instead of a tiny inner element.
     * Walks up the DOM to find interactive or reasonably sized ancestors.
     */
    _findHighlightTarget(element) {
      const INTERACTIVE_TAGS = new Set(['BUTTON', 'A', 'INPUT', 'SELECT', 'TEXTAREA']);
      const INTERACTIVE_ROLES = new Set(['button', 'link', 'tab', 'menuitem', 'option', 'switch']);

      // If element is already interactive, use it directly
      if (INTERACTIVE_TAGS.has(element.tagName)) return element;
      const role = element.getAttribute('role');
      if (role && INTERACTIVE_ROLES.has(role)) return element;

      // Walk up to find a better target
      let candidate = null;
      let current = element.parentElement;
      for (let i = 0; i < 5 && current && current !== document.body; i++) {
        // Check if parent is interactive
        if (INTERACTIVE_TAGS.has(current.tagName)) return current;
        const parentRole = current.getAttribute('role');
        if (parentRole && INTERACTIVE_ROLES.has(parentRole)) return current;

        // Check if parent has a reasonable visual size
        const rect = current.getBoundingClientRect();
        if (rect.width >= 32 && rect.height >= 32) {
          if (!candidate) candidate = current;
          // If the next parent is much wider, stop at current candidate
          const nextParent = current.parentElement;
          if (nextParent && nextParent !== document.body) {
            const nextRect = nextParent.getBoundingClientRect();
            if (nextRect.width > rect.width * 3) return candidate;
          }
        }
        current = current.parentElement;
      }

      return candidate || element;
    }

    _shouldUseTextHighlight(element) {
      if (!element || !element.isConnected) return false;

      const tagName = element.tagName;
      if (['BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'OPTION'].includes(tagName)) return false;
      if (element.isContentEditable) return false;

      const text = (element.innerText || '').trim();
      if (!text) return false;

      const rect = element.getBoundingClientRect();
      if (rect.width < 8 || rect.height < 8) return false;

      const compactTarget = rect.height <= 72
        && rect.width <= Math.min(window.innerWidth * 0.8, 560);

      const role = element.getAttribute('role');
      if (tagName === 'A' || role === 'link') return compactTarget;

      const computed = window.getComputedStyle(element);
      const inlineDisplay = computed.display === 'inline'
        || computed.display === 'inline-block'
        || computed.display === 'inline-flex';

      return inlineDisplay
        && rect.height <= 56
        && rect.width <= Math.min(window.innerWidth * 0.75, 520);
    }

    _clampRect(rect) {
      if (!rect) return null;

      const left = Math.max(0, rect.left);
      const top = Math.max(0, rect.top);
      const right = Math.min(window.innerWidth, rect.left + rect.width);
      const bottom = Math.min(window.innerHeight, rect.top + rect.height);

      if (right <= left || bottom <= top) return null;

      return {
        left: Math.round(left * 100) / 100,
        top: Math.round(top * 100) / 100,
        width: Math.round((right - left) * 100) / 100,
        height: Math.round((bottom - top) * 100) / 100
      };
    }

    _mergeTextRects(rects) {
      if (!rects.length) return [];

      const sorted = rects
        .map(rect => this._clampRect(rect))
        .filter(Boolean)
        .sort((a, b) => (a.top - b.top) || (a.left - b.left));

      if (!sorted.length) return [];

      const merged = [];
      for (const rect of sorted) {
        const previous = merged[merged.length - 1];
        if (!previous) {
          merged.push({ ...rect });
          continue;
        }

        const sameLine = Math.abs(previous.top - rect.top) <= 3
          && Math.abs(previous.height - rect.height) <= 6;
        const closeEnough = rect.left <= (previous.left + previous.width + 12);

        if (sameLine && closeEnough) {
          const right = Math.max(previous.left + previous.width, rect.left + rect.width);
          previous.left = Math.min(previous.left, rect.left);
          previous.top = Math.min(previous.top, rect.top);
          previous.width = right - previous.left;
          previous.height = Math.max(previous.height, rect.height);
        } else {
          merged.push({ ...rect });
        }
      }

      return merged;
    }

    _getTextRects(element) {
      if (!element || !element.isConnected) return [];

      const range = document.createRange();
      try {
        range.selectNodeContents(element);
        const rawRects = Array.from(range.getClientRects())
          .filter(rect => rect.width >= 6 && rect.height >= 8)
          .map(rect => ({
            left: rect.left,
            top: rect.top,
            width: rect.width,
            height: rect.height
          }));
        return this._mergeTextRects(rawRects);
      } catch (e) {
        return [];
      } finally {
        if (typeof range.detach === 'function') {
          range.detach();
        }
      }
    }

    _getUnionBounds(rects) {
      if (!rects.length) return null;

      let left = rects[0].left;
      let top = rects[0].top;
      let right = rects[0].left + rects[0].width;
      let bottom = rects[0].top + rects[0].height;

      for (let i = 1; i < rects.length; i++) {
        const rect = rects[i];
        left = Math.min(left, rect.left);
        top = Math.min(top, rect.top);
        right = Math.max(right, rect.left + rect.width);
        bottom = Math.max(bottom, rect.top + rect.height);
      }

      return this._clampRect({
        left,
        top,
        width: right - left,
        height: bottom - top
      });
    }

    _buildTextHighlightSpec(element) {
      const textRects = this._getTextRects(element);
      if (!textRects.length) return null;

      const expandedRects = textRects
        .map(rect => this._clampRect({
          left: rect.left - 4,
          top: rect.top - 2,
          width: rect.width + 8,
          height: rect.height + 4
        }))
        .filter(Boolean);

      if (!expandedRects.length) return null;

      return {
        mode: 'text',
        rects: expandedRects,
        bounds: this._getUnionBounds(expandedRects)
      };
    }

    _buildBoxHighlightSpec(element) {
      if (!element || !element.isConnected) return null;

      const rect = element.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;

      const tagName = element.tagName;
      const paddingX = ['INPUT', 'TEXTAREA', 'SELECT'].includes(tagName) ? 4 : 6;
      const paddingY = ['INPUT', 'TEXTAREA', 'SELECT'].includes(tagName) ? 4 : (rect.height <= 40 ? 4 : 6);
      const expandedRect = this._clampRect({
        left: rect.left - paddingX,
        top: rect.top - paddingY,
        width: rect.width + paddingX * 2,
        height: rect.height + paddingY * 2
      });

      if (!expandedRect) return null;

      const computed = window.getComputedStyle(element);
      const rawRadius = parseFloat(computed.borderTopLeftRadius);
      const radius = Number.isFinite(rawRadius)
        ? Math.min(18, Math.max(6, rawRadius + 4))
        : (rect.height <= 36 ? 8 : 10);

      return {
        mode: 'box',
        rect: expandedRect,
        bounds: expandedRect,
        radius
      };
    }

    _buildHighlightSpec(element) {
      if (!element || !element.isConnected) return null;

      if (this._shouldUseTextHighlight(element)) {
        const textSpec = this._buildTextHighlightSpec(element);
        if (textSpec) return textSpec;
      }

      return this._buildBoxHighlightSpec(element);
    }

    _ensureBoxOverlay() {
      if (!this.overlayRoot || this.boxOverlay) return;

      this.boxOverlay = document.createElement('div');
      this.boxOverlay.className = 'box-overlay';
      this.overlayRoot.appendChild(this.boxOverlay);
    }

    _clearTextHighlights() {
      if (!this.overlayRoot) return;
      this.overlayRoot.querySelectorAll('.text-highlight').forEach(node => node.remove());
    }

    _renderTextHighlights(rects) {
      if (!this.overlayRoot) return;

      const existing = Array.from(this.overlayRoot.querySelectorAll('.text-highlight'));

      rects.forEach((rect, index) => {
        const node = existing[index] || document.createElement('div');
        if (!existing[index]) {
          node.className = 'text-highlight';
          this.overlayRoot.appendChild(node);
        }

        node.style.top = `${rect.top}px`;
        node.style.left = `${rect.left}px`;
        node.style.width = `${rect.width}px`;
        node.style.height = `${rect.height}px`;

        if (this._isVisible) {
          node.classList.add('active');
        } else {
          node.classList.remove('active');
        }
      });

      for (let i = rects.length; i < existing.length; i++) {
        existing[i].remove();
      }
    }

    _setActiveState(isActive) {
      this._isVisible = isActive;

      if (this.boxOverlay) {
        this.boxOverlay.classList.toggle('active', isActive && this.currentMode === 'box');
      }

      if (this.overlayRoot) {
        this.overlayRoot.querySelectorAll('.text-highlight').forEach(node => {
          node.classList.toggle('active', isActive && this.currentMode === 'text');
        });
      }
    }

    show(element) {
      // Destroy any existing overlay first
      this.destroy();

      // Find the best visual target to highlight
      this.targetElement = this._findHighlightTarget(element);

      // Create host element
      this.host = markOverlayElement(document.createElement('div'), 'action-glow-host');
      this.host.id = 'fsb-action-glow-host';
      // z-index kept as fallback; top-layer via Popover API is the primary mechanism
      this.host.style.cssText = 'all:initial!important;position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;z-index:2147483647!important;pointer-events:none!important;margin:0!important;padding:0!important;border:none!important;background:none!important;';

      // Attach Shadow DOM
      this.shadow = this.host.attachShadow({ mode: 'closed' });

      // Inject styles
      const style = document.createElement('style');
      style.textContent = `
      @keyframes fsbActionGlow {
        0%, 100% {
          box-shadow:
            0 0 6px 2px rgba(255, 140, 0, 0.55),
            0 0 16px 4px rgba(255, 140, 0, 0.33),
            0 0 32px 8px rgba(255, 140, 0, 0.17),
            0 0 56px 12px rgba(255, 140, 0, 0.09);
          border-color: rgba(255, 140, 0, 0.77);
        }
        50% {
          box-shadow:
            0 0 10px 2px rgba(255, 140, 0, 0.77),
            0 0 20px 6px rgba(255, 140, 0, 0.50),
            0 0 40px 12px rgba(255, 140, 0, 0.28),
            0 0 64px 16px rgba(255, 140, 0, 0.13);
          border-color: rgba(255, 140, 0, 1);
        }
      }
      @keyframes fsbGlowAppear {
        0%   { transform: scale(1); }
        40%  { transform: scale(1.03); }
        100% { transform: scale(1); }
      }
      @keyframes fsb-trigger-pulse {
        0%, 100% {
          opacity: 0.55;
          transform: scale(1);
          border-color: rgba(255, 140, 0, 0.55);
          background: rgba(255, 140, 0, 0.03);
        }
        50% {
          opacity: 0.92;
          transform: scale(1.025);
          border-color: rgba(255, 166, 0, 0.85);
          background: rgba(255, 140, 0, 0.08);
        }
      }
      @keyframes fsbTextGlow {
        0%, 100% {
          background: linear-gradient(90deg, rgba(255, 140, 0, 0.30), rgba(255, 166, 0, 0.16));
          box-shadow:
            0 0 0 1px rgba(255, 140, 0, 0.24),
            0 0 10px rgba(255, 140, 0, 0.18);
        }
        50% {
          background: linear-gradient(90deg, rgba(255, 140, 0, 0.44), rgba(255, 166, 0, 0.24));
          box-shadow:
            0 0 0 1px rgba(255, 140, 0, 0.36),
            0 0 16px rgba(255, 140, 0, 0.24);
        }
      }
      .glow-root {
        position: fixed;
        inset: 0;
        pointer-events: none;
      }
      .box-overlay,
      .text-highlight {
        position: fixed;
        pointer-events: none;
        opacity: 0;
        will-change: top, left, width, height, opacity, transform;
      }
      .box-overlay {
        border: 2.5px solid rgba(255, 140, 0, 0.8);
        border-radius: 10px;
        transition: opacity 0.25s ease-out;
        animation: fsbActionGlow 1.5s ease-in-out infinite;
        background: rgba(255, 140, 0, 0.04);
      }
      .box-overlay.active {
        opacity: 1;
        animation: fsbActionGlow 1.5s ease-in-out infinite, fsbGlowAppear 0.3s ease-out;
      }
      .box-overlay.trigger-pulse,
      .box-overlay.trigger-pulse.active {
        opacity: 1;
        border-color: rgba(255, 140, 0, 0.65);
        background: rgba(255, 140, 0, 0.05);
        animation: fsb-trigger-pulse 2.4s ease-in-out infinite;
        will-change: opacity, transform, border-color, background;
      }
      .text-highlight {
        border-radius: 6px;
        transform: scale(0.985);
        transition: opacity 0.18s ease-out, transform 0.18s ease-out;
        background: linear-gradient(90deg, rgba(255, 140, 0, 0.30), rgba(255, 166, 0, 0.16));
        box-shadow:
          0 0 0 1px rgba(255, 140, 0, 0.24),
          0 0 10px rgba(255, 140, 0, 0.18);
      }
      .text-highlight.active {
        opacity: 1;
        transform: scale(1);
        animation: fsbTextGlow 1.3s ease-in-out infinite;
      }
      @media (prefers-reduced-motion: reduce) {
        .box-overlay,
        .text-highlight {
          transition: none;
        }
        .box-overlay.active,
        .text-highlight.active {
          animation: none;
        }
        .box-overlay.trigger-pulse,
        .box-overlay.trigger-pulse.active {
          animation: none;
          opacity: 1;
          transform: none;
          border-color: rgba(255, 140, 0, 0.75);
          background: rgba(255, 140, 0, 0.08);
        }
      }
    `;
      this.shadow.appendChild(style);

      this.overlayRoot = document.createElement('div');
      this.overlayRoot.className = 'glow-root';
      this.shadow.appendChild(this.overlayRoot);

      // Promote to top layer via Popover API for guaranteed rendering above all page content
      this._inTopLayer = promoteToTopLayer(this.host);
      if (!this._inTopLayer) {
        document.documentElement.appendChild(this.host);
      }
      raiseStatusChrome();

      // Position over element
      // Phase 229-01 (OVERLAY-02): initial sync compute, then mark cache clean
      // so the first rAF tick does not redundantly recompute.
      this._rectDirty = true;
      this._updatePosition();
      this._rectDirty = false;
      if (!this.currentGeometry) {
        this.destroy();
        return;
      }

      // Trigger fade-in on next frame
      requestAnimationFrame(() => {
        this._setActiveState(true);
      });

      // Start position tracking
      this._startTracking();
    }

    showPulse(element) {
      this.show(element);
      this._pulseMode = true;
      if (this.boxOverlay) {
        this.boxOverlay.classList.add('trigger-pulse');
      }
    }

    clearPulse() {
      // Only tear down the shared overlay when it is actually showing a trigger
      // pulse. A concurrent action re-targets this singleton via show() (which
      // resets _pulseMode via its destroy-first path), so destroying here
      // unconditionally would wipe an in-progress action highlight.
      var wasPulse = this._pulseMode;
      this._pulseMode = false;
      if (this.boxOverlay) {
        this.boxOverlay.classList.remove('trigger-pulse');
      }
      if (wasPulse) {
        this.destroy();
      }
    }

    _updatePosition() {
      if (!this.targetElement || !this.overlayRoot) return;

      // Check if element is still in DOM
      if (!this.targetElement.isConnected) {
        this.destroy();
        return;
      }

      const spec = this._buildHighlightSpec(this.targetElement);
      if (!spec || !spec.bounds) {
        this.destroy();
        return;
      }

      this.currentMode = spec.mode;

      if (spec.mode === 'text') {
        if (this.boxOverlay) {
          this.boxOverlay.classList.remove('active');
          this.boxOverlay.style.display = 'none';
        }
        this._renderTextHighlights(spec.rects || []);
      } else {
        this._clearTextHighlights();
        this._ensureBoxOverlay();
        this.boxOverlay.style.display = 'block';
        this.boxOverlay.style.top = `${spec.rect.top}px`;
        this.boxOverlay.style.left = `${spec.rect.left}px`;
        this.boxOverlay.style.width = `${spec.rect.width}px`;
        this.boxOverlay.style.height = `${spec.rect.height}px`;
        this.boxOverlay.style.borderRadius = `${spec.radius || 10}px`;
        if (this._isVisible) {
          this.boxOverlay.classList.add('active');
        } else {
          this.boxOverlay.classList.remove('active');
        }
        if (this._pulseMode) {
          this.boxOverlay.classList.add('trigger-pulse');
        }
      }

      this.currentGeometry = {
        mode: spec.mode,
        x: spec.bounds.left,
        y: spec.bounds.top,
        w: spec.bounds.width,
        h: spec.bounds.height,
        fragments: spec.rects
          ? spec.rects.map(rect => ({
              x: rect.left,
              y: rect.top,
              w: rect.width,
              h: rect.height
            }))
          : null
      };
    }

    _startTracking() {
      // Phase 229-01 (OVERLAY-02): attach invalidation listeners ONCE per lifecycle.
      // Cached rect is reused on every rAF tick until resize/scroll/show() fires.
      if (!this._listenersAttached) {
        this._onWindowChange = () => { this._rectDirty = true; };
        window.addEventListener('resize', this._onWindowChange);
        window.addEventListener('scroll', this._onWindowChange, { passive: true, capture: true });
        this._listenersAttached = true;
      }
      const track = () => {
        // PERF: Stop tracking if host element was removed from DOM (prevents RAF leak)
        if (!this.host || !document.documentElement.contains(this.host)) {
          this.trackingId = null;
          return;
        }
        // Cheap (no layout flush) connection check -- preserves destroy-on-disconnect.
        if (this.targetElement && !this.targetElement.isConnected) {
          this.destroy();
          return;
        }
        // Only recompute geometry when rect cache is dirty.
        if (this._rectDirty) {
          this._updatePosition();
          this._rectDirty = false;
        }
        if (this.targetElement) {
          this.trackingId = requestAnimationFrame(track);
        }
      };
      this.trackingId = requestAnimationFrame(track);
    }

    _stopTracking() {
      if (this.trackingId) {
        cancelAnimationFrame(this.trackingId);
        this.trackingId = null;
      }
      // Phase 229-01 (OVERLAY-02): remove invalidation listeners so they do not leak.
      if (this._listenersAttached && this._onWindowChange) {
        window.removeEventListener('resize', this._onWindowChange);
        window.removeEventListener('scroll', this._onWindowChange, { passive: true, capture: true });
        this._listenersAttached = false;
        this._onWindowChange = null;
      }
    }

    hide() {
      this._stopTracking();

      this._setActiveState(false);

      // Wait for fade-out transition then clean up
      setTimeout(() => {
        if (this.host) {
          demoteFromTopLayer(this.host);
          this.host.remove();
        }
        this.host = null;
        this.shadow = null;
        this.overlayRoot = null;
        this.boxOverlay = null;
        this.targetElement = null;
        this.currentGeometry = null;
        this.currentMode = null;
        this._isVisible = false;
        this._pulseMode = false;
        this._inTopLayer = false;
      }, 250);
    }

    destroy() {
      this._stopTracking();
      if (this.host) {
        demoteFromTopLayer(this.host);
        this.host.remove();
      }
      this.host = null;
      this.shadow = null;
      this.overlayRoot = null;
      this.boxOverlay = null;
      this.targetElement = null;
      this.currentGeometry = null;
      this.currentMode = null;
      this._isVisible = false;
      this._pulseMode = false;
      this._inTopLayer = false;
    }
  }

  // Singleton instance for action glow overlay
  const actionGlowOverlay = new ActionGlowOverlay();

  /**
   * ElementInspector - Debugging tool for inspecting elements as FSB sees them
   *
   * Allows users to hover over elements to see their bounds and click to inspect
   * detailed information including selectors FSB would try, attributes, and
   * interactability status. Uses Shadow DOM for complete style isolation.
   */
  class ElementInspector {
    constructor() {
      this.isActive = false;
      this.hoverOverlay = null;
      this.inspectionPanel = null;
      this.currentElement = null;
      this.activeIndicator = null;
      this.handleMouseMove = this.handleMouseMove.bind(this);
      this.handleClick = this.handleClick.bind(this);
    }

    enable() {
      if (this.isActive) return;
      this.isActive = true;
      this.createHoverOverlay();
      this.createInspectionPanel();
      this.createActiveIndicator();
      document.addEventListener('mousemove', this.handleMouseMove, true);
      document.addEventListener('click', this.handleClick, true);
    }

    disable() {
      if (!this.isActive) return;
      this.isActive = false;
      document.removeEventListener('mousemove', this.handleMouseMove, true);
      document.removeEventListener('click', this.handleClick, true);
      if (this.hoverOverlay) { demoteFromTopLayer(this.hoverOverlay); this.hoverOverlay.remove(); this.hoverOverlay = null; this._hoverInTopLayer = false; }
      if (this.inspectionPanel) { demoteFromTopLayer(this.inspectionPanel); this.inspectionPanel.remove(); this.inspectionPanel = null; this._panelInTopLayer = false; }
      if (this.activeIndicator) { demoteFromTopLayer(this.activeIndicator); this.activeIndicator.remove(); this.activeIndicator = null; this._indicatorInTopLayer = false; }
      this.currentElement = null;
    }

    createHoverOverlay() {
      if (this.hoverOverlay) return;
      this.hoverOverlay = markOverlayElement(document.createElement('div'), 'inspector-hover');
      this.hoverOverlay.id = 'fsb-inspector-overlay';
      // z-index kept as fallback; top-layer via Popover API is the primary mechanism
      // Use visibility:hidden instead of display:none for popover compatibility
      this.hoverOverlay.style.cssText = 'all:initial!important;position:fixed!important;pointer-events:none!important;z-index:2147483647!important;border:2px dashed #FF8C00!important;background:rgba(255,165,0,0.1)!important;visibility:hidden!important;box-sizing:border-box!important;margin:0!important;padding:0!important;inset:auto!important;';
      this._hoverInTopLayer = promoteToTopLayer(this.hoverOverlay);
      if (!this._hoverInTopLayer) {
        document.documentElement.appendChild(this.hoverOverlay);
      }
    }

    createInspectionPanel() {
      if (this.inspectionPanel) return;
      this.inspectionPanel = markOverlayElement(document.createElement('div'), 'inspector-panel');
      this.inspectionPanel.id = 'fsb-inspector-panel';
      // z-index kept as fallback; top-layer via Popover API is the primary mechanism
      // Use visibility:hidden instead of display:none for popover compatibility
      this.inspectionPanel.style.cssText = 'all:initial!important;position:fixed!important;inset:auto!important;bottom:20px!important;right:20px!important;z-index:2147483647!important;visibility:hidden!important;margin:0!important;padding:0!important;border:none!important;background:none!important;';
      const shadow = this.inspectionPanel.attachShadow({ mode: 'open' });
      const style = document.createElement('style');
      style.textContent = ':host{all:initial!important}*{box-sizing:border-box;margin:0;padding:0}.panel{width:350px;max-height:400px;overflow-y:auto;background:#fff;border-radius:8px;box-shadow:0 4px 20px rgba(0,0,0,0.3);font-family:system-ui,-apple-system,sans-serif;font-size:12px;color:#333}.header{display:flex;justify-content:space-between;align-items:center;padding:12px 16px;background:#FF8C00;color:#fff;border-radius:8px 8px 0 0;font-weight:600}.header-tag{font-size:14px}.badge{display:inline-block;background:rgba(255,255,255,0.2);padding:2px 6px;border-radius:4px;font-size:10px;margin-left:4px}.close-btn{background:none;border:none;color:#fff;font-size:18px;cursor:pointer;padding:0 4px;line-height:1}.close-btn:hover{opacity:0.8}.section{padding:12px 16px;border-bottom:1px solid #eee}.section:last-child{border-bottom:none}.section-title{font-weight:600;color:#666;margin-bottom:8px;font-size:11px;text-transform:uppercase;letter-spacing:0.5px}.selector-list{list-style:none}.selector-item{display:flex;align-items:flex-start;margin-bottom:6px;gap:8px}.selector-index{background:#f0f0f0;color:#666;padding:2px 6px;border-radius:3px;font-size:10px;min-width:20px;text-align:center}.selector-value{font-family:Monaco,Menlo,monospace;font-size:11px;word-break:break-all;color:#0066cc}.attr-list{display:grid;grid-template-columns:auto 1fr;gap:4px 12px}.attr-key{font-weight:500;color:#666}.attr-value{font-family:Monaco,Menlo,monospace;font-size:11px;color:#333;word-break:break-all}.check-list{display:grid;grid-template-columns:1fr 1fr;gap:6px}.check-item{display:flex;align-items:center;gap:6px}.check-pass{color:#22c55e}.check-fail{color:#ef4444}.position-info{font-family:Monaco,Menlo,monospace;font-size:11px;color:#666}.text-preview{font-style:italic;color:#666;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}';
      shadow.appendChild(style);
      const container = document.createElement('div');
      container.className = 'panel';
      container.innerHTML = '<div class="section">' + ov('entry_inspect', 'Click an element to inspect') + '</div>';
      shadow.appendChild(container);
      this._panelInTopLayer = promoteToTopLayer(this.inspectionPanel);
      if (!this._panelInTopLayer) {
        document.documentElement.appendChild(this.inspectionPanel);
      }
    }

    createActiveIndicator() {
      if (this.activeIndicator) return;
      this.activeIndicator = markOverlayElement(document.createElement('div'), 'inspector-indicator');
      this.activeIndicator.id = 'fsb-inspector-indicator';
      // z-index kept as fallback; top-layer via Popover API is the primary mechanism
      this.activeIndicator.style.cssText = 'all:initial!important;position:fixed!important;inset:auto!important;top:10px!important;left:50%!important;transform:translateX(-50%)!important;z-index:2147483647!important;background:#FF8C00!important;color:#fff!important;padding:6px 16px!important;border-radius:20px!important;font-family:system-ui,-apple-system,sans-serif!important;font-size:12px!important;font-weight:600!important;box-shadow:0 2px 10px rgba(0,0,0,0.3)!important;pointer-events:none!important;margin:0!important;border:none!important;';
      this.activeIndicator.textContent = ov('entry_inspector', 'FSB Inspector Mode (Ctrl+Shift+E to exit)');
      this.activeIndicator.setAttribute('dir', localeDir());
      this._indicatorInTopLayer = promoteToTopLayer(this.activeIndicator);
      if (!this._indicatorInTopLayer) {
        document.documentElement.appendChild(this.activeIndicator);
      }
    }

    handleMouseMove(e) {
      if (!this.isActive) return;
      const element = document.elementFromPoint(e.clientX, e.clientY);
      if (!element || this.isOwnElement(element)) return;
      if (element !== this.currentElement) {
        this.currentElement = element;
        this.updateOverlayPosition(element);
      }
    }

    handleClick(e) {
      if (!this.isActive) return;
      e.preventDefault();
      e.stopPropagation();
      const element = document.elementFromPoint(e.clientX, e.clientY);
      if (!element || this.isOwnElement(element)) return;
      this.showInspectionPanel(element);
    }

    isOwnElement(element) {
      return element === this.hoverOverlay || element === this.inspectionPanel || element === this.activeIndicator || this.inspectionPanel?.contains(element) || this.hoverOverlay?.contains(element) || this.activeIndicator?.contains(element);
    }

    updateOverlayPosition(element) {
      if (!this.hoverOverlay || !element) return;
      const rect = element.getBoundingClientRect();
      this.hoverOverlay.style.setProperty('top', rect.top + 'px', 'important');
      this.hoverOverlay.style.setProperty('left', rect.left + 'px', 'important');
      this.hoverOverlay.style.setProperty('width', rect.width + 'px', 'important');
      this.hoverOverlay.style.setProperty('height', rect.height + 'px', 'important');
      this.hoverOverlay.style.setProperty('visibility', 'visible', 'important');
    }

    getElementInspection(element) {
      if (!element) return null;
      const selectors = FSB.generateSelectors(element);
      const rect = element.getBoundingClientRect();
      const style = window.getComputedStyle(element);
      return {
        tagName: element.tagName,
        id: element.id || null,
        className: FSB.getClassName(element) || null,
        selectors: selectors,
        preferredSelector: selectors[0]?.selector || null,
        attributes: {
          'data-testid': element.getAttribute('data-testid'),
          'aria-label': element.getAttribute('aria-label'),
          'role': element.getAttribute('role'),
          'type': element.type || null,
          'name': element.name || null,
          'href': element.href || null,
          'value': element.value ? element.value.substring(0, 50) : null
        },
        interactability: {
          isVisible: style.display !== 'none' && style.visibility !== 'hidden' && parseFloat(style.opacity) > 0,
          isEnabled: !element.disabled,
          isInViewport: rect.top >= 0 && rect.left >= 0 && rect.bottom <= window.innerHeight && rect.right <= window.innerWidth,
          receivesPointerEvents: style.pointerEvents !== 'none'
        },
        boundingRect: { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) },
        text: element.innerText ? element.innerText.substring(0, 100) : null
      };
    }

    showInspectionPanel(element) {
      const inspection = this.getElementInspection(element);
      if (!inspection || !this.inspectionPanel) return;
      const shadow = this.inspectionPanel.shadowRoot;
      const container = shadow.querySelector('.panel');
      if (!container) return;
      let headerContent = '<span class="header-tag">&lt;' + inspection.tagName.toLowerCase() + '&gt;</span>';
      if (inspection.id) headerContent += '<span class="badge">#' + inspection.id + '</span>';
      let selectorsHtml = '<ul class="selector-list">';
      inspection.selectors.forEach((sel, idx) => {
        const uniqueIcon = sel.isUnique ? ' [unique]' : ' [' + sel.matchCount + ' matches]';
        selectorsHtml += '<li class="selector-item"><span class="selector-index">' + (idx + 1) + '</span><span class="selector-value">' + this.escapeHtml(sel.selector) + uniqueIcon + '</span></li>';
      });
      selectorsHtml += '</ul>';
      let attrsHtml = '<div class="attr-list">';
      let hasAttrs = false;
      for (const [key, value] of Object.entries(inspection.attributes)) {
        if (value !== null && value !== undefined) {
          hasAttrs = true;
          attrsHtml += '<span class="attr-key">' + key + ':</span><span class="attr-value">' + this.escapeHtml(String(value)) + '</span>';
        }
      }
      attrsHtml += '</div>';
      const checks = inspection.interactability;
      const checkIcon = (pass) => pass ? '<span class="check-pass">OK</span>' : '<span class="check-fail">FAIL</span>';
      const checkRow = (pass, label) => '<div class="check-item">' + checkIcon(pass) + ' ' + label + '</div>';
      const interactHtml = '<div class="check-list">'
        + checkRow(checks.isVisible, ov('entry_check_visible', 'Visible'))
        + checkRow(checks.isEnabled, ov('entry_check_enabled', 'Enabled'))
        + checkRow(checks.isInViewport, ov('entry_check_viewport', 'In Viewport'))
        + checkRow(checks.receivesPointerEvents, ov('entry_check_pointer', 'Pointer Events'))
        + '</div>';
      const pos = inspection.boundingRect;
      const positionHtml = '<span class="position-info">x: ' + pos.x + ', y: ' + pos.y + ', w: ' + pos.width + ', h: ' + pos.height + '</span>';
      let textHtml = '';
      if (inspection.text) textHtml = '<div class="section"><div class="section-title">' + ov('entry_text_content', 'Text Content') + '</div><div class="text-preview">' + this.escapeHtml(inspection.text) + '</div></div>';
      container.innerHTML = '<div class="header"><div>' + headerContent + '</div><button class="close-btn" id="fsb-close-panel">x</button></div><div class="section"><div class="section-title">' + ov('entry_selectors', 'Selectors FSB Would Try') + '</div>' + selectorsHtml + '</div>' + (hasAttrs ? '<div class="section"><div class="section-title">' + ov('entry_attributes', 'Attributes') + '</div>' + attrsHtml + '</div>' : '') + '<div class="section"><div class="section-title">' + ov('entry_interact', 'Interactability') + '</div>' + interactHtml + '</div><div class="section"><div class="section-title">' + ov('entry_position', 'Position') + '</div>' + positionHtml + '</div>' + textHtml;
      const closeBtn = shadow.querySelector('#fsb-close-panel');
      if (closeBtn) closeBtn.addEventListener('click', () => { this.inspectionPanel.style.setProperty('visibility', 'hidden', 'important'); });
      this.inspectionPanel.style.setProperty('visibility', 'visible', 'important');
    }

    escapeHtml(text) {
      const div = document.createElement('div');
      div.textContent = text;
      return div.innerHTML;
    }
  }

  // Singleton instance for element inspector
  const elementInspector = new ElementInspector();

  // Keyboard shortcut to toggle inspection mode (Ctrl+Shift+E)
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.shiftKey && e.key === 'E') {
      e.preventDefault();
      if (elementInspector.isActive) elementInspector.disable();
      else elementInspector.enable();
    }
  });

  // VIS-07: Clean up visual feedback on page navigation/unload
  // PERF: Also disconnect MutationObservers to prevent orphaned observers on BFCache navigation
  window.addEventListener('beforeunload', () => {
    try {
      // Clear the overlay watchdog timer on page unload
      if (FSB._overlayWatchdogTimer) {
        clearTimeout(FSB._overlayWatchdogTimer);
        FSB._overlayWatchdogTimer = null;
      }
      viewportGlow.destroy();
      actionGlowOverlay.destroy();
      // The page may stay after all (a download, a "leave this page?" question),
      // so an open bar or answer goes only with the page itself.
      if (!FSB.headsUp?.up()) progressOverlay.destroy();
      replayPlayerOverlay.destroy();
      elementInspector.disable();
      FSB.overlayState = null;
      // Disconnect MutationObservers to prevent leaks on BFCache/re-injection
      if (FSB.domStateManager && FSB.domStateManager.mutationObserver) {
        FSB.domStateManager.mutationObserver.disconnect();
      }
      if (FSB.elementCache && FSB.elementCache.observer) {
        FSB.elementCache.observer.disconnect();
      }
    } catch (e) { /* ignore cleanup errors on unload */ }
  });

  window.addEventListener('pagehide', (e) => {
    // Returning through the back-forward cache starts with normal pointer routing.
    window.__fsbPagePointerInputs = 0;
    progressOverlay.placement?.finish(false);
    progressOverlay.placement?.updateHitTesting();
    if (e.persisted) return;
    try {
      actionGlowOverlay.destroy();
      replayPlayerOverlay.destroy();
    } catch (_err) { /* ignore cleanup errors on pagehide */ }
  });

  // ============================================================================
  // Attach all exports to FSB namespace
  // ============================================================================

  // Classes (for potential subclassing or testing)
  FSB.ProgressOverlay = ProgressOverlay;
  FSB.ReplayPlayerOverlay = ReplayPlayerOverlay;
  FSB.ViewportGlow = ViewportGlow;
  FSB.ActionGlowOverlay = ActionGlowOverlay;
  FSB.TriggerBadge = TriggerBadge;
  FSB.ElementInspector = ElementInspector;

  // Singleton instances
  FSB.progressOverlay = progressOverlay;
  FSB.replayPlayerOverlay = replayPlayerOverlay;
  FSB.viewportGlow = viewportGlow;
  FSB.actionGlowOverlay = actionGlowOverlay;
  FSB.triggerBadge = triggerBadge;
  FSB.elementInspector = elementInspector;

  // Utility functions
  FSB.promoteToTopLayer = promoteToTopLayer;
  FSB.demoteFromTopLayer = demoteFromTopLayer;

  // Shared mutable state
  FSB.lastActionStatusText = lastActionStatusText;

  window.FSB._modules['visual-feedback'] = { loaded: true, timestamp: Date.now() };

  // Phase 229-01: test-only export hook (CommonJS) so jsdom-free node tests
  // can construct ProgressOverlay/ActionGlowOverlay in isolation. Production
  // Chrome extension context never enters this branch (no module global).
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      ProgressOverlay: ProgressOverlay,
      ReplayPlayerOverlay: ReplayPlayerOverlay,
      ActionGlowOverlay: ActionGlowOverlay,
      PROGRESS_TEXT_DEBOUNCE_MS: PROGRESS_TEXT_DEBOUNCE_MS,
      REPLAY_PLAYER_HIDE_DELAY_MS: REPLAY_PLAYER_HIDE_DELAY_MS,
      REPLAY_PLAYER_FADE_MS: REPLAY_PLAYER_FADE_MS
    };
  }
})();
