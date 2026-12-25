/**
 * FSB toolbar action icon - state-driven static / animated frames.
 *
 * Quick 260728-k2v. Replaces the old chrome.action badge connection dot with a
 * frame-swapped toolbar icon carrying one distinct motion per state, as drawn in
 * the design export (Orbit / Sweep / Breathe / Capability ring).
 *
 * Each form quotes an existing on-page signal where one exists, so the icon and
 * the page read as one system. Three of the four do:
 *
 *   idle      - base glyph only, at full strength.
 *   thinking  - SWEEP. The status pill's track sweep in visual-feedback.js
 *               (1.2s ease-in-out, 38% fill, translateX -120% -> 320%). No
 *               orbit bead.
 *   acting    - ORBIT. The ViewportGlow perimeter bead, 4s, _getDuration().
 *   calling   - CAPABILITY RING. An inset violet border repeating while an
 *               invocation is in flight, plus a ping travelling INWARD -- an
 *               icon cannot paint outside its own box, so the design's outward
 *               spread is unrenderable.
 *               From the design export. The status pill plays the same ring
 *               on its border, from this module's clock (getMotion), and it
 *               deliberately diverges from ViewportGlow's 4s calling glow.
 *   watching  - BREATHE. Quotes the trigger badge dot's 2.4s ease-in-out
 *               cadence and loops for as long as a watch remains armed. The
 *               mark fades over a fixed black plate while a deliberately
 *               amplified orange bloom keeps the motion legible at 16px.
 *
 * Everything canvas, timer and persistence related lives in this file. The
 * service worker drives it through the small public API at the bottom.
 *
 * Every form is drawn on the artwork's black tile, or on its white counterpart
 * when FSB's theme is set to Light (TILES). On Safari the black tile has a
 * lifted twin, shown while the focused tab is one FSB cannot act on (Safari's
 * inactive icon, below). Nothing else about a state changes.
 *
 * Classic script. Loaded into the MV3 service worker global scope.
 */

(function () {
  'use strict';

  // ---- Locked geometry + cadence -----------------------------------------
  var FRAME_INTERVAL_MS = 66;        // ~15fps. chrome.alarms floors at 30s.
  var BEAD_FRACTION = 0.12;          // bead spans 12% of the orbit path
  var FADE_FRACTION = 0.02;          // 2% of the path fades at each end
  var SIZES = [16, 32];              // toolbar renders 16/24/32 DIPs
  var ORBIT_WIDTH_RATIO = 0.10;
  // Full bleed, so the toolbar mark is the same size as the static manifest icon.
  // Orbit's centreline sits half its own width inside that tile: its outside edge
  // is flush with the tile's edge, round the corners too, without being clipped
  // by the canvas.
  var GLYPH_SCALE = 1.0;
  // The tile's corner radius as a share of its side: 30px on the 128px artwork,
  // the same rounding the showcase draws its icon tiles with. The PNGs carry it in
  // their alpha (scripts/build-icon-corners.mjs cuts it), every frame is cut with
  // that alpha in renderFrame, and the orbit, ring and ping follow the same curve.
  // tests/fsb-icon-corners.test.js keeps this equal to the files.
  var CORNER_RATIO = 30 / 128;
  var BEAD_SEGMENTS = 24;
  var SEAM_OVERLAP = 0.5;            // fraction of a segment

  // ---- Sweep (thinking) ---------------------------------------------------
  // Shared with the status pill's track sweep in visual-feedback.js. The track is
  // scaled for legibility rather than proportionally -- a 4/128 height lands at
  // half a pixel at 16px.
  var SWEEP_TRACK_W_RATIO = 0.594;   // 76/128, the design's own 32px check
  var SWEEP_TRACK_H_RATIO = 0.0625;  // 8/128 -> 1px at 16, 2px at 32
  var SWEEP_TRACK_H_MIN = 1;
  // The artwork's baked-in tag ends at y 0.656, so 0.75 keeps the track in the
  // clear band beneath it.
  var SWEEP_CENTER_Y_RATIO = 0.75;
  var SWEEP_FILL_FRACTION = 0.38;
  var SWEEP_FROM_PCT = -1.20;        // translateX(-120%), of the fill's own width
  var SWEEP_TO_PCT = 3.20;           // translateX(320%)
  var SWEEP_TRACK_COLOR = 'rgba(255, 255, 255, 0.1)';

  // ---- Breathe (watching) -------------------------------------------------
  // Canonical cadence: the .badge-dot fsb-trigger-badge-dot keyframe, 2.4s
  // ease-in-out. The dot also scales 1 -> 1.15; the icon does not, because
  // rescaling the mark at 16px aliases it. The glow colour is the dot's own
  // static box-shadow colour.
  var GLOW_RGB = '255, 140, 0';
  // The plate the lockup sits on. Repainting it is not the "opaque background"
  // the notes warn against -- the artwork already carries this exact tile; this
  // just keeps it solid while the mark above it fades.
  var PLATE_COLOR = '#000000';
  var BREATHE_MIN_ALPHA = 0.45;
  var BREATHE_GLOW_RATIO = 0.15625;  // 20/128 -> 2.5px at 16, 5px at 32
  var BREATHE_GLOW_ALPHA = 0.95;
  // Null means the breathe runs for as long as a watch is armed. This is the one
  // line that decides whether an armed trigger keeps the service worker awake:
  // set it to a number (6000 was the previous value) to restore a bounded hold.
  var BREATHE_HOLD_MS = null;
  // The settle frame is not invented: it is the badge dot's reduced-motion state
  // (animation: none; opacity: 0.85) plus its static 8px glow.
  var SETTLE_ALPHA = 0.85;
  var SETTLE_GLOW_RATIO = 0.0625;    // 8/128
  var SETTLE_GLOW_ALPHA = 0.75;

  // ---- Capability ring (calling) ------------------------------------------
  // Design-only. 3/128 is sub-pixel at both output sizes, so the stroke has a
  // 1px floor and the ring reads as a hairline border rather than a 3px band.
  // Scaled for legibility rather than proportionally, exactly as the sweep track
  // is: the design's 3/128 lands at 0.75px on a 32px tile, and the 1px hairline
  // it floored to did not read as a per-call pulse at toolbar size.
  var CAP_COLOR = '#8b5cf6';
  var CAP_RING_W_RATIO = 0.0625;     // 2px at 32, 1px at 16
  var CAP_RING_W_MIN = 1;
  var CAP_PING_INSET_RATIO = 0.15;   // ~4.8px of inward travel at 32
  var CAP_ALPHA_HIGH = 0.9;
  var CAP_ALPHA_LOW = 0.35;
  var CAP_PING_ALPHA = 0.55;
  var CAP_PING_STOP = 0.7;           // the keyframe's 70% stop

  // ---- Tile edge (white tile only) ----------------------------------------
  // A white tile on Chrome's white toolbar has no visible edge, so the mark
  // floats loose. A neutral hairline traces the tile's rounded outline from the
  // inside -- the tile is full bleed, so there is no room outside it for a
  // shadow. One CSS pixel at either density, scaled like the capability ring.
  var EDGE_W_RATIO = 0.0625;         // 1px at 16, 2px at 32
  var EDGE_W_MIN = 1;

  var INTENT_KEY = 'fsbActionIconIntent';
  var ANIMATIONS_KEY = 'animatedActionHighlights';
  // Armed only while a loop is owed. A frozen static frame needs no repair --
  // action state lives in the browser process and survives eviction intact --
  // so a permanent beat here would wake the worker every 30s forever for
  // nothing, which is the same keepalive shape that kept watching static.
  var WATCHDOG_ALARM = 'fsb-action-icon-watchdog';
  var WATCHDOG_PERIOD_MINUTES = 0.5;   // Chrome's periodic floor.
  // How long the latest tool call on a tab keeps its activity claim alive.
  // The form's own duration still controls each animation cycle.
  var ACTIVITY_TTL_MS = 60000;
  // A rejected action update must not turn into the same 15fps failure loop as
  // a healthy animation. Retry the latest desired frame at a bounded cadence;
  // a success resets the backoff immediately.
  var EMIT_RETRY_BASE_MS = 1000;
  var EMIT_RETRY_MAX_MS = 30000;
  // One source per output size. icon16 is not a downscale of icon128 -- its mark
  // was redrawn about a fifth chunkier to stay legible, so 16 has to come from
  // its own asset or the mark renders thin. 128 into 32 is an exact 4:1 reduction.
  var GLYPH_PATHS = { 16: 'assets/icon16.png', 32: 'assets/icon128.png' };
  // The white tile's pair: the same artwork with its luminance inverted, written
  // by scripts/build-icon-corners.mjs. Fetched only once Light is chosen.
  var LIGHT_GLYPH_PATHS = { 16: 'assets/icon16_light.png', 32: 'assets/icon128_light.png' };

  // ---- Tiles --------------------------------------------------------------
  // FSB's theme setting can put the icon on a white tile: the brand's light logo,
  // which is the dark one with its luminance inverted. The icon takes the theme
  // an FSB page shows: Light, or System while the OS is light, puts it on the
  // white tile, and Dark or System while the OS is dark keeps the black one. A
  // worker can see neither the OS theme nor the page's localStorage, so
  // the Control Panel (options.js) copies both the choice (THEME_KEY) and what
  // it resolved to there (EFFECTIVE_KEY), and messages the worker when it does.
  // An OS switch made while it is not open reaches the icon the next time it
  // opens. Without a resolved value, as before any page has copied
  // one, only an explicit Light moves the icon.
  //
  // tint and glow are the breathe's two blend steps (drawMarkGlow); each tile's
  // pair leaves that tile's own plate untouched. edge is the hairline drawTileEdge
  // traces round the tile; the black tile needs none. art names the tile whose
  // artwork (glyphs) a tile is drawn from, so the black tile's twin shares its
  // decode. floor is the level drawTileFloor raises every channel to.
  var THEME_KEY = 'fsbThemePreference';
  var EFFECTIVE_KEY = 'fsbThemeEffective';
  // The lifted tile's floor. Safari's inactive icon needs an average luminance
  // above 0.1, and #1a1a1a takes the black tile from 0.050 to 0.138, and its
  // breathe's dimmest frame from 0.034 to 0.123.
  var LIFT_FLOOR = '#1a1a1a';
  var TILES = {
    dark: { art: 'dark', glyphs: GLYPH_PATHS, plate: PLATE_COLOR, track: SWEEP_TRACK_COLOR, tint: 'multiply', glow: 'lighter' },
    // The track is the dark tile's 10% white turned to 10% black; the status pill
    // it quotes has no light form to copy. The edge reads as #cccccc on the plate.
    light: { art: 'light', glyphs: LIGHT_GLYPH_PATHS, plate: '#ffffff', track: 'rgba(0, 0, 0, 0.1)', tint: 'screen', glow: 'multiply', edge: 'rgba(0, 0, 0, 0.2)' },
    // Safari only: the black tile, every channel raised to LIFT_FLOOR after the
    // mark is drawn, so the white lettering and every motion stay as they are.
    lifted: { art: 'dark', plate: PLATE_COLOR, track: SWEEP_TRACK_COLOR, tint: 'multiply', glow: 'lighter', floor: LIFT_FLOOR }
  };

  // ---- Safari's rim -------------------------------------------------------
  // Safari tints any toolbar icon it judges grayscale: it keeps only the alpha
  // and paints it gray, or the accent colour while FSB is active on the page. A
  // pixel counts as coloured when its channel spread is at least 25/255, and the
  // icon keeps its colours when 3% of its visible pixels are. Both tiles are
  // black and white, so on Safari the tile's outermost CSS pixel, the ring the
  // white tile draws its hairline in, carries a 16% wash of FSB orange: #291600
  // on the black tile, #d4c2ab over the white tile's hairline. The ring is about
  // a fifth of the icon, and each of its pixels has a spread of about 41. It is
  // drawn with the plate (drawTileEdge), so no state fades it and the motions
  // paint over it. The tile, the lettering and every motion stay exactly what
  // Chrome draws. scripts/generate-safari-toolbar-icons.mjs gives the static
  // icons the same rim.
  var tintedToolbar = globalThis.FsbPlatform?.caps?.tintsGrayscaleToolbarIcon === true;
  var TOOLBAR_RIM = tintedToolbar ? 'rgba(255, 140, 0, 0.16)' : null;

  // ---- Safari's inactive icon ---------------------------------------------
  // On a tab FSB cannot act on (the Start Page, an empty new tab, about:, a site
  // the user has not allowed), Safari greys the icon out: it fills the icon's
  // silhouette with the label colour, and draws the icon's own luminance back
  // over it only when the icon's average luminance (Rec.709, over a 4x4
  // reduction) is above 0.1. The black tile is 0.050, so it showed as a plain
  // white square, or a plain black one in light appearance. The white tile is
  // 0.92 and keeps its letters. So while the focused tab is one FSB cannot act
  // on, the black tile gives way to its lifted twin (TILES.lifted, 0.138),
  // which Safari shows as a gray tile with white letters. Tabs FSB can act on
  // keep the black tile. The icon is global, so it follows the focused window
  // (refreshPageAccess). Chrome draws its icon in colour everywhere and tracks
  // nothing.
  var tracksPageAccess = tintedToolbar && typeof chrome !== 'undefined' && !!chrome
    && !!chrome.tabs && typeof chrome.tabs.query === 'function'
    && !!chrome.runtime && typeof chrome.runtime.getURL === 'function';

  // Normalized fade width expressed within the bead's own 0..1 span.
  var FADE_SPAN = FADE_FRACTION / BEAD_FRACTION;

  // ---- Locked forms, palettes + periods -----------------------------------
  // Each state names its own canonical source; only acting still tracks
  // ViewportGlow. `bounded` means the loop runs for that long and then settles.
  // Keyed by the form itself. The old phase names (acting / thinking / calling)
  // would actively mislead here: orbit now means READING, so a key called
  // "acting" naming the read animation is a trap for the next reader.
  var STATES = {
    // Driving the browser. The status pill's track sweep -- 1.2s ease-in-out.
    sweep: { duration: 1200, form: 'sweep', from: '#ff8c00', to: '#ff6600', animated: true },
    // Reading. ViewportGlow _getDuration() + .state-acting custom properties.
    orbit: { duration: 4000, form: 'orbit', from: '#ff6600', to: '#ff8c00', animated: true },
    // An in-flight capability invocation. From the design export; the status pill plays it too.
    ring: { duration: 1600, form: 'ring', from: '#8b5cf6', to: '#8b5cf6', animated: true },
    // A trigger watch. fsb-trigger-badge-dot cadence.
    breathe: { duration: 2400, form: 'breathe', from: '#ff8c00', to: '#ffa500', animated: true, bounded: BREATHE_HOLD_MS },
    // The page is asking the user something in FSB's vault sheet (a PIN, a
    // login). The design's orange ring and key dot: it tells the real prompt
    // from a lookalike drawn by the page.
    ask: { duration: 1600, form: 'ask', from: '#ff8c00', to: '#ff8c00', animated: true }
  };

  // Highest claim wins. A watch outranks everything on every tab: it is the one
  // state the user armed deliberately and is waiting on.
  // The ask outranks a watch: the user is the one being waited on.
  var RANK = { ask: 5, breathe: 4, ring: 3, orbit: 2, sweep: 1 };

  // ---- Module state -------------------------------------------------------
  var unavailable = false;
  var ready = false;
  var initPromise = null;
  var liveSessionProbe = null;

  var contexts = Object.create(null);       // size -> CanvasRenderingContext2D
  var scratches = Object.create(null);      // size -> scratch ctx, for the glow
  // Frames and bitmaps are kept per tile, so a theme switch can never paint one
  // tile's frames on the other, and switching back is instant.
  var animatedFrames = Object.create(null); // 'tile:state' -> array of frame records
  var animatedBuilds = Object.create(null); // 'tile:state' -> in-flight build promise
  var staticFrames = Object.create(null);   // tile -> { key -> frame record }
  var canonicalFrameBuckets = Object.create(null); // pixel hash -> frame records
  var glyphCaches = Object.create(null);    // artwork -> decoded bitmaps, shared by builds and tiles
  var glyphBuilds = Object.create(null);    // artwork -> in-flight decode
  var emitFailureLogged = false;

  // The toolbar icon is global but the things it reports are not: several tabs
  // and several agents can be doing different things at once. Each source keeps
  // its own claim and the icon renders the highest-ranked one, so nothing is
  // decided by whoever wrote last.
  var claims = Object.create(null);   // 'session:' | 'capability:' | 'watch:' keyed by tab -> state
  var preReadyClaimKeys = Object.create(null); // keys explicitly touched before restore
  var activities = Object.create(null);  // claim key -> { timer, owner } of the latest activity there
  var capabilityCounts = Object.create(null); // 'capability:<tabId>' -> in-flight invoke count
  // The on-page status pill plays the same motion as the icon. It needs each
  // tab's winning form and the moment it began, so it can place itself in the
  // cycle from the wall clock.
  var claimSince = Object.create(null);  // claim key -> Date.now() when it took its current state
  var motionListeners = [];
  var motionTabsSent = Object.create(null); // tab key -> true while it was last told of a motion
  var motionNotifyQueued = false;
  var resolved = null;                // the state currently on screen
  var animating = false;
  var animationsEnabled = true;
  var tile = 'dark';                  // the tile on screen
  var wantedTile = 'dark';            // the latest tile asked for; ahead of `tile` while it builds
  var themeTile = 'dark';             // the tile FSB's theme resolves to, 'dark' or 'light'
  var themeExplicit = false;          // a theme switch arrived, so the stored value read at init is stale
  var pageAccess = true;              // FSB can act on the focused tab; only Safari's tracking clears it
  var accessCalls = 0;                // refreshPageAccess calls; only the latest applies
  var accessPending = null;           // the latest access read, while it runs
  var preferenceListenerArmed = false;
  var syncCalls = 0;                  // syncPreferences calls; only the latest applies
  var startTime = 0;
  var timerId = null;
  // chrome.action.setIcon is asynchronous. Keep one browser-process update in
  // flight and one latest-wins mailbox behind it; otherwise a slow browser can
  // accumulate stale frames faster than it can display them.
  var lastEmitted = null;             // last frame whose setIcon call succeeded
  var activeEmitFrame = null;
  var pendingEmitFrame = null;
  var emitInFlight = false;
  var emitBlocked = false;
  var emitRetryTimerId = null;
  var emitFailureCount = 0;
  var watchdogArmed = false;

  // ---- Colour helpers -----------------------------------------------------

  function parseHex(hex) {
    return {
      r: parseInt(hex.slice(1, 3), 16),
      g: parseInt(hex.slice(3, 5), 16),
      b: parseInt(hex.slice(5, 7), 16)
    };
  }

  function mixColor(head, tail, t, alpha) {
    var r = Math.round(head.r + (tail.r - head.r) * t);
    var g = Math.round(head.g + (tail.g - head.g) * t);
    var b = Math.round(head.b + (tail.b - head.b) * t);
    return 'rgba(' + r + ', ' + g + ', ' + b + ', ' + alpha + ')';
  }

  // Alpha ramp across the bead: 0 -> 1 over the leading fade, 1 -> 0 over the
  // trailing fade, solid in between. Mirrors the overlay's own bead profile.
  function beadAlpha(t) {
    if (t < FADE_SPAN) return t / FADE_SPAN;
    if (t > 1 - FADE_SPAN) return (1 - t) / FADE_SPAN;
    return 1;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function alphaColor(rgb, alpha) {
    return 'rgba(' + rgb + ', ' + alpha + ')';
  }

  // ---- CSS timing functions ------------------------------------------------
  // Frames are built once per state and never inside the tick, so solving the
  // bezier by bisection is more than fast enough and reads clearer than Newton.

  function bezierAxis(p1, p2, t) {
    var mt = 1 - t;
    return 3 * mt * mt * t * p1 + 3 * mt * t * t * p2 + t * t * t;
  }

  function cubicBezier(p1x, p1y, p2x, p2y, x) {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    var lo = 0;
    var hi = 1;
    var mid = 0;
    for (var i = 0; i < 24; i++) {
      mid = (lo + hi) / 2;
      if (bezierAxis(p1x, p2x, mid) < x) lo = mid; else hi = mid;
    }
    return bezierAxis(p1y, p2y, (lo + hi) / 2);
  }

  function easeInOut(x) { return cubicBezier(0.42, 0, 0.58, 1, x); }
  function easeOut(x) { return cubicBezier(0, 0, 0.58, 1, x); }

  // ---- Canvas -------------------------------------------------------------

  function contextFor(size) {
    var ctx = contexts[size];
    if (!ctx) {
      // willReadFrequently keeps getImageData off the GPU readback path.
      ctx = new OffscreenCanvas(size, size).getContext('2d', { willReadFrequently: true });
      contexts[size] = ctx;
    }
    return ctx;
  }

  // Probed rather than assumed. Assigning an unsupported filter is silently
  // ignored instead of throwing, so the only way to tell is to read it back.
  var dropShadows = null;

  function supportsDropShadow(ctx) {
    if (dropShadows !== null) return dropShadows;
    try {
      ctx.filter = 'blur(1px)';
      dropShadows = typeof ctx.filter === 'string' && ctx.filter.indexOf('blur') !== -1;
      ctx.filter = 'none';
    } catch (_e) {
      dropShadows = false;
    }
    return dropShadows;
  }

  // One scratch surface per size, reused. Needed because the artwork is a FLAT
  // tile: the mark is distinguished from the plate by luminance, not by alpha,
  // so it cannot be isolated with a composite op on the main canvas.
  function scratchFor(size) {
    var ctx = scratches[size];
    if (!ctx) {
      ctx = new OffscreenCanvas(size, size).getContext('2d', { willReadFrequently: true });
      scratches[size] = ctx;
    }
    return ctx;
  }

  // An orange halo around the MARK, not around the tile.
  //
  // On the black tile, 'multiply' on the scratch turns the white mark orange and
  // leaves the black plate black (x * 0 = 0). Compositing that back with
  // 'lighter' then adds only where the scratch is non-black, so the halo hugs
  // the lettering and the plate contributes nothing. A filter on the tile itself
  // would halo the whole tile. The white tile uses the counterparts: 'screen'
  // turns the black mark orange and leaves the white plate white
  // (1 - 0 * (1 - x) = 1), and 'multiply' then leaves white untouched (x * 1 = x).
  //
  // The scratch starts as a square of the plate colour, which under the rounded
  // artwork rebuilds the full tile. Without it, the tint over the transparent
  // corners would paint them orange (a blend over nothing leaves the source
  // colour), and the blur would carry that orange into the tile.
  function drawMarkGlow(ctx, size, bitmap, spec, offset, drawn, look) {
    var scratch = scratchFor(size);
    scratch.globalCompositeOperation = 'source-over';
    scratch.globalAlpha = 1;
    scratch.filter = 'none';
    scratch.clearRect(0, 0, size, size);
    scratch.fillStyle = look.plate;
    scratch.fillRect(0, 0, size, size);
    scratch.drawImage(bitmap, offset, offset, drawn, drawn);
    scratch.globalCompositeOperation = look.tint;
    scratch.fillStyle = alphaColor(GLOW_RGB, 1);
    scratch.fillRect(0, 0, size, size);
    scratch.globalCompositeOperation = 'source-over';

    ctx.globalCompositeOperation = look.glow;
    ctx.globalAlpha = spec.glowAlpha;
    ctx.filter = 'blur(' + (spec.glowRatio * size).toFixed(2) + 'px)';
    ctx.drawImage(scratch.canvas, 0, 0);
    ctx.filter = 'none';
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  // The design's breathe animates the LOCKUP inside a static black plate -- the
  // plate itself never moves. Fading the artwork instead fades the whole icon,
  // because the artwork IS the plate. So the plate is painted solid first and the
  // mark composited over it: black-on-black is a no-op, so only the lettering
  // varies. The white tile does the same over a white plate.
  //
  // Every frame starts from that plate as a full square. The artwork's cut
  // corners are plain plate colour (black, or white in the light pair), so the
  // square under it rebuilds the uncut tile; renderFrame then cuts the finished
  // frame back to the artwork's own rounded edge, so whatever was drawn near a
  // corner ends on exactly the edge pixels of the static icon.
  function drawGlyph(ctx, size, bitmap, spec, look) {
    var drawn = size * GLYPH_SCALE;
    var offset = (size - drawn) / 2;

    ctx.fillStyle = look.plate;
    ctx.fillRect(0, 0, size, size);

    var markAlpha = typeof spec.glyphAlpha === 'number' ? spec.glyphAlpha : 1;
    var wantsGlow = typeof spec.glowRatio === 'number' && spec.glowRatio > 0
      && spec.glowAlpha > 0 && supportsDropShadow(ctx);
    if (markAlpha >= 1 && !wantsGlow) {
      ctx.drawImage(bitmap, offset, offset, drawn, drawn);
      return;
    }

    if (wantsGlow) drawMarkGlow(ctx, size, bitmap, spec, offset, drawn, look);
    ctx.globalAlpha = markAlpha;
    ctx.drawImage(bitmap, offset, offset, drawn, drawn);
    ctx.globalAlpha = 1;
  }

  // The tile's outline inset by `inset` px, its radius shrunk by the same amount
  // so the curve stays parallel to the tile's edge. Square once that reaches 0.
  function tilePath(ctx, size, inset) {
    var span = size - inset * 2;
    var radius = Math.max(0, CORNER_RATIO * size - inset);
    if (radius > 0) {
      roundRectPath(ctx, inset, inset, span, span, radius);
      return;
    }
    ctx.beginPath();
    ctx.rect(inset, inset, span, span);
  }

  // The lifted tile's floor: every channel raised to look.floor, drawn right
  // after the glyph. 'lighten' keeps the larger of the two values, so the black
  // plate becomes the floor while the white lettering, its anti-aliased edges
  // and the breathe's glow stay as drawn, and the rim and the motions paint over
  // it as they paint over the plate. Probed like the blur filter: an engine that
  // ignored 'lighten' would paint the floor over the mark, so it then draws
  // nothing and the tile stays black. The black and white tiles have no floor.
  function drawTileFloor(ctx, size, look) {
    if (!look.floor) return;
    ctx.globalCompositeOperation = 'lighten';
    if (ctx.globalCompositeOperation === 'lighten') {
      ctx.fillStyle = look.floor;
      ctx.fillRect(0, 0, size, size);
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  // The white tile's hairline, inset by half its width so its outside edge is
  // the tile's own rounded edge, and on Safari the rim (TOOLBAR_RIM) over the
  // same ring, on every tile. Both belong to the plate: drawn right after the
  // glyph and the lifted tile's floor, so the orbit, sweep and ring paint over
  // them and the breathe never fades them. The path is closed and smooth, so cap
  // and join never show; leaving them alone keeps the motion strokes that follow
  // identical on every tile.
  function drawTileEdge(ctx, size, look) {
    if (!look.edge && !TOOLBAR_RIM) return;
    var width = Math.max(EDGE_W_MIN, Math.round(EDGE_W_RATIO * size));
    ctx.lineWidth = width;
    var strokes = [look.edge, TOOLBAR_RIM];
    for (var i = 0; i < strokes.length; i++) {
      if (!strokes[i]) continue;
      ctx.strokeStyle = strokes[i];
      tilePath(ctx, size, width / 2);
      ctx.stroke();
    }
  }

  // The orbit's centreline: the tile's outline inset by half the stroke, so the
  // bead's outside edge runs flush with the tile along the sides and round the
  // corners. Eight runs, clockwise from where the top side's straight run
  // begins: one straight run per side and a quarter arc per corner.
  function orbitGeometry(size) {
    var width = ORBIT_WIDTH_RATIO * size;
    var half = width / 2;
    var side = size - width;
    var radius = Math.min(side / 2, Math.max(0, CORNER_RATIO * size - half));
    var left = half;
    var top = half;
    var right = size - half;
    var bottom = size - half;
    var straight = side - radius * 2;
    var arc = Math.PI / 2 * radius;
    return {
      width: width,
      radius: radius,
      runs: [
        { length: straight, line: [left + radius, top, right - radius, top] },
        { length: arc, arc: [right - radius, top + radius, -Math.PI / 2, 0] },
        { length: straight, line: [right, top + radius, right, bottom - radius] },
        { length: arc, arc: [right - radius, bottom - radius, 0, Math.PI / 2] },
        { length: straight, line: [right - radius, bottom, left + radius, bottom] },
        { length: arc, arc: [left + radius, bottom - radius, Math.PI / 2, Math.PI] },
        { length: straight, line: [left, bottom - radius, left, top + radius] },
        { length: arc, arc: [left + radius, top + radius, Math.PI, Math.PI * 1.5] }
      ],
      perimeter: (straight + arc) * 4,
      // Half the top run is top centre: Orbit's 12 o'clock start.
      startOffset: straight / 2
    };
  }

  function orbitPointAt(geometry, run, t) {
    var f = run.length > 0 ? t / run.length : 0;
    if (run.line) {
      return { x: lerp(run.line[0], run.line[2], f), y: lerp(run.line[1], run.line[3], f) };
    }
    var angle = lerp(run.arc[2], run.arc[3], f);
    return {
      x: run.arc[0] + geometry.radius * Math.cos(angle),
      y: run.arc[1] + geometry.radius * Math.sin(angle)
    };
  }

  // Append one unwrapped distance interval. Straight runs become lines and
  // corners become arcs, so a segment that turns a corner follows the tile and
  // never shortcuts across the artwork. A square tile has zero-length arcs,
  // which become plain corner vertices joined with a miter.
  function appendOrbitInterval(ctx, geometry, start, end) {
    var runs = geometry.runs;
    var base = Math.floor(start / geometry.perimeter) * geometry.perimeter;
    var from = start - base;
    var to = end - base;
    var index = 0;
    var runStart = 0;
    while (index < runs.length * 2 && runStart + runs[index % runs.length].length <= from) {
      runStart += runs[index % runs.length].length;
      index++;
    }
    var first = true;
    for (var guard = 0; runStart < to && guard < runs.length * 3; guard++, index++) {
      var run = runs[index % runs.length];
      var t0 = Math.max(0, from - runStart);
      var t1 = Math.min(run.length, to - runStart);
      if (run.length === 0) {
        var corner = orbitPointAt(geometry, run, 0);
        if (first) ctx.moveTo(corner.x, corner.y);
        else ctx.lineTo(corner.x, corner.y);
        first = false;
      } else if (t1 > t0) {
        var p0 = orbitPointAt(geometry, run, t0);
        if (first) ctx.moveTo(p0.x, p0.y);
        if (run.line) {
          var p1 = orbitPointAt(geometry, run, t1);
          ctx.lineTo(p1.x, p1.y);
        } else {
          ctx.arc(run.arc[0], run.arc[1], geometry.radius,
            lerp(run.arc[2], run.arc[3], t0 / run.length),
            lerp(run.arc[2], run.arc[3], t1 / run.length));
        }
        first = false;
      }
      runStart += run.length;
    }
  }

  // Canvas has no gradient primitive that follows an arbitrary path. The bead
  // is therefore a short sequence of colour/alpha segments, pre-rendered with
  // the rest of the animation. A segment that crosses a corner follows the
  // tile's curve, keeping the outside edge fully inside the tile.
  function strokeOrbit(ctx, size, palette, progress) {
    var geometry = orbitGeometry(size);
    var head = parseHex(palette.from);
    var tail = parseHex(palette.to);
    var start = progress * geometry.perimeter + geometry.startOffset;
    ctx.lineWidth = geometry.width;
    ctx.lineCap = 'butt';
    ctx.lineJoin = 'miter';
    ctx.miterLimit = 2;
    for (var i = 0; i < BEAD_SEGMENTS; i++) {
      var t0 = i / BEAD_SEGMENTS;
      var t1 = (i + 1) / BEAD_SEGMENTS;
      var mid = (t0 + t1) / 2;
      var alpha = beadAlpha(mid);
      if (alpha <= 0) continue;
      // Butt caps meet exactly, which can leave an antialiasing hairline.
      // Everything but the last segment runs slightly long to cover it; the last
      // one still ends at exactly BEAD_FRACTION.
      var tEnd = i === BEAD_SEGMENTS - 1 ? t1 : t1 + SEAM_OVERLAP / BEAD_SEGMENTS;
      ctx.strokeStyle = mixColor(head, tail, mid, alpha);
      var d0 = start + t0 * BEAD_FRACTION * geometry.perimeter;
      var d1 = start + tEnd * BEAD_FRACTION * geometry.perimeter;
      ctx.beginPath();
      appendOrbitInterval(ctx, geometry, d0, d1);
      ctx.stroke();
    }
  }

  // ---- Sweep --------------------------------------------------------------

  // arcTo rather than the native roundRect, matching the shape already used at
  // extension/lib/visualization/knowledge-graph.js.
  function roundRectPath(ctx, x, y, w, h, r) {
    if (r > h / 2) r = h / 2;
    if (r > w / 2) r = w / 2;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function barPath(ctx, x, y, w, h, r) {
    if (r > 0) { roundRectPath(ctx, x, y, w, h, r); return; }
    // A 1px track has no room for a radius, and arcTo with r=0 is just a rect.
    ctx.beginPath();
    ctx.rect(x, y, w, h);
  }

  function drawSweep(ctx, size, palette, progress, look) {
    var trackW = SWEEP_TRACK_W_RATIO * size;
    var trackH = Math.max(SWEEP_TRACK_H_MIN, Math.round(SWEEP_TRACK_H_RATIO * size));
    var x = (size - trackW) / 2;
    var y = Math.round(SWEEP_CENTER_Y_RATIO * size - trackH / 2);
    var radius = trackH <= 2 ? 0 : trackH / 2;

    ctx.fillStyle = look.track;
    barPath(ctx, x, y, trackW, trackH, radius);
    ctx.fill();

    // The fill is translated by a multiple of its OWN width, exactly as the
    // canonical translateX percentages do, and the track clips it the way
    // .fsb-progress-bar's overflow:hidden does.
    var fillW = SWEEP_FILL_FRACTION * trackW;
    var fillX = x + lerp(SWEEP_FROM_PCT, SWEEP_TO_PCT, easeInOut(progress)) * fillW;
    ctx.save();
    barPath(ctx, x, y, trackW, trackH, radius);
    ctx.clip();
    var grad = ctx.createLinearGradient(fillX, y, fillX + fillW, y);
    grad.addColorStop(0, palette.from);
    grad.addColorStop(1, palette.to);
    ctx.fillStyle = grad;
    barPath(ctx, fillX, y, fillW, trackH, radius);
    ctx.fill();
    ctx.restore();
  }

  // ---- Capability ring ----------------------------------------------------

  // Two strokes: the inset border, whose alpha dips and recovers, and a ping.
  // The design's ping spreads outward, which an icon cannot do -- there is no
  // canvas outside the tile -- so it travels inward from the border instead.
  // Both follow the tile's rounded outline at their own inset.
  function drawCapabilityRing(ctx, size, progress) {
    var rgb = parseHex(CAP_COLOR);
    var width = Math.max(CAP_RING_W_MIN, Math.round(CAP_RING_W_RATIO * size));
    var half = width / 2;
    var ringAlpha;
    var pingAlpha = 0;
    var pingTravel = 0;
    if (progress < CAP_PING_STOP) {
      var out = easeOut(progress / CAP_PING_STOP);
      ringAlpha = lerp(CAP_ALPHA_HIGH, CAP_ALPHA_LOW, out);
      pingAlpha = lerp(CAP_PING_ALPHA, 0, out);
      pingTravel = out;
    } else {
      ringAlpha = lerp(CAP_ALPHA_LOW, CAP_ALPHA_HIGH,
        easeOut((progress - CAP_PING_STOP) / (1 - CAP_PING_STOP)));
    }

    ctx.lineWidth = width;
    ctx.lineCap = 'butt';
    ctx.strokeStyle = mixColor(rgb, rgb, 0, ringAlpha);
    tilePath(ctx, size, half);
    ctx.stroke();

    if (pingAlpha <= 0) return;
    var inset = half + CAP_PING_INSET_RATIO * size * pingTravel;
    var span = size - inset * 2;
    if (span <= 0) return;
    ctx.strokeStyle = mixColor(rgb, rgb, 0, pingAlpha);
    tilePath(ctx, size, inset);
    ctx.stroke();
  }

  // An orange inset ring and a key dot in the bottom-right corner, the dot
  // easing between 85% and full strength.
  function drawAskBadge(ctx, size, progress) {
    var rgb = parseHex(STATES.ask.from);
    var width = Math.max(CAP_RING_W_MIN, Math.round(CAP_RING_W_RATIO * size));
    var half = width / 2;
    ctx.lineWidth = width;
    ctx.lineCap = 'butt';
    ctx.strokeStyle = mixColor(rgb, rgb, 0, 1);
    // The tile's rounded outline, as the capability ring draws it, so the
    // corner cut in renderFrame never clips the ring's corners.
    tilePath(ctx, size, half);
    ctx.stroke();
    var pulse = progress < 0.5 ? easeInOut(progress / 0.5) : 1 - easeInOut((progress - 0.5) / 0.5);
    var radius = Math.max(2.5, size * 0.22);
    var cx = size - radius - width * 0.5;
    var cy = size - radius - width * 0.5;
    ctx.fillStyle = mixColor(rgb, rgb, 0, lerp(0.85, 1, pulse));
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = Math.max(1, Math.round(size / 32));
    ctx.strokeStyle = 'rgba(11, 11, 13, 0.85)';
    ctx.stroke();
  }

  // Renders one frame at every shipped size, each from its own source bitmap.
  // The only background is the artwork's own tile, rebuilt as a square under it
  // (drawGlyph). A service worker cannot read the toolbar theme, so the tile is
  // the one FSB's own theme resolves to (TILES), or on Safari the black tile's
  // lifted twin, floored right after the mark (drawTileFloor). The white tile
  // also gets its edge, and on Safari every tile gets the rim that keeps it in
  // colour (drawTileEdge). The last step cuts each frame with the artwork's
  // alpha, so its rounded corners are pixel-for-pixel the static icon's in every
  // state.
  //
  // Exactly one clearRect per frame, which opens it: the test harness splits its
  // recorded op log on clearRect to reconstruct frames. The glyph is the first
  // bitmap draw and the corner cut is the last.
  function renderFrame(bitmaps, spec, look) {
    look = look || TILES.dark;
    var frame = {};
    for (var i = 0; i < SIZES.length; i++) {
      var size = SIZES[i];
      var ctx = contextFor(size);
      var progress = spec.progress || 0;
      ctx.clearRect(0, 0, size, size);
      drawGlyph(ctx, size, bitmaps[size], spec, look);
      drawTileFloor(ctx, size, look);
      drawTileEdge(ctx, size, look);
      if (spec.form === 'orbit') strokeOrbit(ctx, size, spec.palette, progress);
      else if (spec.form === 'sweep') drawSweep(ctx, size, spec.palette, progress, look);
      else if (spec.form === 'ring') drawCapabilityRing(ctx, size, progress);
      else if (spec.form === 'ask') drawAskBadge(ctx, size, progress);
      var drawn = size * GLYPH_SCALE;
      var offset = (size - drawn) / 2;
      ctx.globalCompositeOperation = 'destination-in';
      ctx.drawImage(bitmaps[size], offset, offset, drawn, drawn);
      ctx.globalCompositeOperation = 'source-over';
      frame[size] = ctx.getImageData(0, 0, size, size);
    }
    // Reuse this exact request object for every cycle. Rebuilding the two nested
    // dictionaries at 15fps creates avoidable garbage even though the ImageData
    // records themselves are cached.
    frame.request = { imageData: { 16: frame[16], 32: frame[32] } };
    return internFrame(frame);
  }

  function imageDataEqual(a, b) {
    if (a === b) return true;
    var left = a && a.data;
    var right = b && b.data;
    if (!left || !right || left.length !== right.length) return false;
    for (var i = 0; i < left.length; i++) {
      if (left[i] !== right[i]) return false;
    }
    return true;
  }

  function framePixelsEqual(a, b) {
    return !!a && !!b
      && imageDataEqual(a[16], b[16])
      && imageDataEqual(a[32], b[32]);
  }

  function framePixelHash(frame) {
    var hash = 2166136261;
    for (var s = 0; s < SIZES.length; s++) {
      var pixels = frame && frame[SIZES[s]] && frame[SIZES[s]].data;
      if (!pixels) return null;
      hash ^= pixels.length;
      hash = Math.imul(hash, 16777619);
      for (var i = 0; i < pixels.length; i++) {
        hash ^= pixels[i];
        hash = Math.imul(hash, 16777619);
      }
    }
    return String(hash >>> 0);
  }

  // Intern across static frames and every animation cycle. Hashing narrows the
  // search; the full byte comparison at both sizes is authoritative, so a hash
  // collision can never suppress a visible frame.
  function internFrame(frame) {
    var hash = framePixelHash(frame);
    if (hash === null) return frame;
    var bucket = canonicalFrameBuckets[hash];
    if (!bucket) {
      canonicalFrameBuckets[hash] = [frame];
      return frame;
    }
    for (var i = 0; i < bucket.length; i++) {
      if (framePixelsEqual(bucket[i], frame)) return bucket[i];
    }
    bucket.push(frame);
    return frame;
  }

  // Per-frame parameters for one state at one point in its cycle. CSS applies a
  // timing function BETWEEN adjacent keyframes, so a form with an intermediate
  // stop eases each segment separately rather than easing the whole cycle once.
  function frameSpec(state, progress) {
    var def = STATES[state];
    var spec = { form: def.form, palette: def, progress: progress };
    if (def.form === 'breathe') {
      // 0%,100% -> min, 50% -> peak.
      var toPeak = progress < 0.5
        ? easeInOut(progress / 0.5)
        : 1 - easeInOut((progress - 0.5) / 0.5);
      spec.glyphAlpha = lerp(BREATHE_MIN_ALPHA, 1, toPeak);
      // Blur AND alpha both ramp, per drop-shadow(0 0 0 ..0) -> (0 0 10px ..85).
      // Animating only the alpha would fade a fixed-size halo in and out; the
      // design blooms the halo outward from nothing.
      spec.glowRatio = lerp(0, BREATHE_GLOW_RATIO, toPeak);
      spec.glowAlpha = lerp(0, BREATHE_GLOW_ALPHA, toPeak);
    }
    return spec;
  }

  // What an armed watch shows before its frames exist -- during init, and on the
  // repair path after a worker restart. The breathe itself no longer settles.
  function settledSpec() {
    return {
      form: 'breathe',
      palette: STATES.breathe,
      progress: 0,
      glyphAlpha: SETTLE_ALPHA,
      glowRatio: SETTLE_GLOW_RATIO,
      glowAlpha: SETTLE_GLOW_ALPHA
    };
  }

  function closeGlyphs(bitmaps) {
    for (var i = 0; i < SIZES.length; i++) {
      var bitmap = bitmaps[SIZES[i]];
      if (bitmap) bitmap.close();
    }
  }

  // One bitmap per output size. createImageBitmap rejects SVG sources in a
  // worker, so PNG is the only viable base image here. A partial failure closes
  // whatever already decoded rather than stranding it. `art` is a tile's art
  // key, the tile whose glyphs it draws from.
  async function loadGlyphs(art) {
    var paths = TILES[art].glyphs;
    var bitmaps = {};
    try {
      for (var i = 0; i < SIZES.length; i++) {
        var size = SIZES[i];
        var response = await fetch(chrome.runtime.getURL(paths[size]));
        var blob = await response.blob();
        bitmaps[size] = await createImageBitmap(blob);
      }
    } catch (e) {
      closeGlyphs(bitmaps);
      throw e;
    }
    return bitmaps;
  }

  // Decoded once per worker and artwork, and kept. Every state's build used to
  // re-fetch and re-decode both PNGs, so a session that touched all four states
  // paid the I/O and the decode four times over. The bitmaps are small; the
  // decode is not. The black tile and its lifted twin share one decode.
  function ensureGlyphs(art) {
    if (glyphCaches[art]) return Promise.resolve(glyphCaches[art]);
    if (glyphBuilds[art]) return glyphBuilds[art];
    var build = loadGlyphs(art).then(function (bitmaps) {
      glyphCaches[art] = bitmaps;
      delete glyphBuilds[art];
      return bitmaps;
    }, function (e) {
      delete glyphBuilds[art];
      throw e;
    });
    glyphBuilds[art] = build;
    return build;
  }

  // Only the two resting frames and one Ring kickoff are rendered up front. A
  // worker wake that never animates should not pay for full animation cycles.
  // The set is published whole, so a tile's resting frames are all there or
  // none are.
  async function buildStaticCache(name) {
    var look = TILES[name];
    var bitmaps = await ensureGlyphs(look.art);
    var frames = Object.create(null);
    // Idle is the bare glyph: no form, so nothing is drawn over the artwork.
    frames['idle'] = renderFrame(bitmaps, {}, look);
    // Keep the reduced-motion watching frame cached alongside idle so a cold
    // restore can render watch state without rebuilding the glyphs.
    frames['watching'] = renderFrame(bitmaps, settledSpec(), look);
    // Keep one Ring frame ready so a short capability invoke can paint
    // immediately without delaying business logic for the full frame build.
    frames['ring:kickoff'] = renderFrame(bitmaps, frameSpec('ring', 0), look);
    staticFrames[name] = frames;
  }

  // The animated frames for `state` on the tile on screen, or undefined until
  // they are built.
  function framesFor(state) {
    return animatedFrames[tile + ':' + state];
  }

  // One state's worth of frames on one tile, rendered on first use and kept for
  // the life of the worker. Concurrent callers share the in-flight build; a
  // failed build is dropped so a later transition can retry it.
  function ensureAnimatedFrames(state, name) {
    var key = name + ':' + state;
    if (animatedFrames[key]) return Promise.resolve(animatedFrames[key]);
    if (animatedBuilds[key]) return animatedBuilds[key];
    var build = (async function () {
      var look = TILES[name];
      var bitmaps = await ensureGlyphs(look.art);
      var count = Math.round(STATES[state].duration / FRAME_INTERVAL_MS);
      var frames = new Array(count);
      for (var f = 0; f < count; f++) {
        frames[f] = renderFrame(bitmaps, frameSpec(state, f / count), look);
      }
      animatedFrames[key] = frames;
      return frames;
    })();
    animatedBuilds[key] = build;
    build.catch(function (e) {
      delete animatedBuilds[key];
      console.error('[FSB] action icon: could not render ' + state + ' frames:', e && e.message);
    });
    return build;
  }

  // ---- Emission -----------------------------------------------------------

  // Reported once. A repaint failure repeats every frame, so the first one is
  // the only useful signal and the rest would be noise.
  function noteEmitFailure(err) {
    if (emitFailureLogged) return;
    emitFailureLogged = true;
    console.error('[FSB] action icon: setIcon failed; updates paused and will retry with backoff:', err && err.message);
  }

  function clearEmitRetry() {
    if (emitRetryTimerId === null) return;
    clearTimeout(emitRetryTimerId);
    emitRetryTimerId = null;
  }

  function emitRetryDelay() {
    var exponent = Math.max(0, Math.min(emitFailureCount - 1, 10));
    return Math.min(EMIT_RETRY_MAX_MS, EMIT_RETRY_BASE_MS * Math.pow(2, exponent));
  }

  function scheduleEmitRetry() {
    clearEmitRetry();
    emitRetryTimerId = setTimeout(function () {
      emitRetryTimerId = null;
      emitBlocked = false;
      // A failed frame is stale by definition after a backoff. Re-derive from
      // wall clock so recovery resumes at the same phase the old loop intended.
      pendingEmitFrame = null;
      var desired = animating && resolved ? frameAt(Date.now()) : staticFrame();
      emit(desired);
      if (animating && resolved && !emitBlocked) startLoop();
    }, emitRetryDelay());
  }

  function finishEmit(frame) {
    emitInFlight = false;
    activeEmitFrame = null;
    lastEmitted = frame;
    emitBlocked = false;
    emitFailureCount = 0;
    clearEmitRetry();
    drainEmit();
  }

  function failEmit(frame, err) {
    emitInFlight = false;
    activeEmitFrame = null;
    emitBlocked = true;
    emitFailureCount++;
    // Preserve only the latest desired frame; the retry recomputes its phase.
    if (!pendingEmitFrame) pendingEmitFrame = frame;
    stopLoop();
    noteEmitFailure(err);
    scheduleEmitRetry();
  }

  function drainEmit() {
    if (emitInFlight || emitBlocked || !pendingEmitFrame) return;
    var frame = pendingEmitFrame;
    pendingEmitFrame = null;
    if (frame === lastEmitted) {
      drainEmit();
      return;
    }
    emitInFlight = true;
    activeEmitFrame = frame;
    try {
      var result = chrome.action.setIcon(frame.request || {
        imageData: { 16: frame[16], 32: frame[32] }
      });
      if (result && typeof result.then === 'function') {
        result.then(function () { finishEmit(frame); }, function (err) { failEmit(frame, err); });
      } else {
        finishEmit(frame);
      }
    } catch (e) {
      failEmit(frame, e);
    }
  }

  // Always global. A per-surface icon permanently shadows the global one, which
  // would silently strand the loop for that surface.
  function emit(frame) {
    if (!frame) return;
    if (!emitInFlight && !emitBlocked && frame === lastEmitted) return;
    if (frame === activeEmitFrame) {
      // The in-flight frame became current again before it committed. Any queued
      // frame is now stale, so discard it rather than displaying it out of phase.
      pendingEmitFrame = null;
      return;
    }
    if (frame === pendingEmitFrame) return;
    pendingEmitFrame = frame;
    drainEmit();
  }

  // A settled breathe keeps its claim, so the resting frame it lands on is the
  // watching one; only an empty claim set falls back to idle.
  function staticFrame() {
    var frames = staticFrames[tile];
    if (!frames) return null;
    return frames[resolved === 'breathe' ? 'watching' : 'idle'];
  }

  function frameAt(now) {
    var frames = framesFor(resolved);
    if (!frames || !frames.length) return null;
    var duration = STATES[resolved].duration;
    var elapsed = (now - startTime) % duration;
    var progress = elapsed / duration;
    var index = Math.min(frames.length - 1, Math.floor(progress * frames.length));
    return frames[index];
  }

  // ---- Loop ---------------------------------------------------------------

  // Find the next point on the ORIGINAL 66ms poll grid whose canonical frame is
  // different. Skipped poll points would have reached emit() and returned on the
  // same object, so omitting their timer wake cannot alter a displayed pixel or
  // the time at which a distinct frame is requested.
  function nextVisibleTickDelay(now, currentFrame) {
    var frames = framesFor(resolved);
    if (!frames || !frames.length) return null;
    var elapsed = Math.max(0, now - startTime);
    var ordinal = Math.floor(elapsed / FRAME_INTERVAL_MS) + 1;
    var checks = frames.length * 3 + 3;
    var hold = STATES[resolved].bounded;
    for (var i = 0; i < checks; i++, ordinal++) {
      var candidateTime = startTime + ordinal * FRAME_INTERVAL_MS;
      if (typeof hold === 'number' && candidateTime - startTime >= hold) {
        return Math.max(0, candidateTime - now);
      }
      if (frameAt(candidateTime) !== currentFrame) {
        return Math.max(0, candidateTime - now);
      }
    }
    // An entire cycle (with ample rounding headroom) is byte-identical. There is
    // no visible transition to schedule; state and watchdog intent remain intact.
    return null;
  }

  function scheduleNextTick(now, currentFrame) {
    if (!animating || !resolved || emitBlocked) return;
    var delay = nextVisibleTickDelay(now, currentFrame);
    if (delay === null) return;
    timerId = setTimeout(tick, delay);
  }

  function tick() {
    timerId = null;
    if (!animating || !resolved) {
      stopLoop();
      return;
    }
    var now = Date.now();
    // A bounded form says its piece and stops. Holding the loop open for an
    // always-armed state is exactly the keepalive shape being avoided.
    var hold = STATES[resolved].bounded;
    if (typeof hold === 'number' && now - startTime >= hold) {
      settleAnimation();
      return;
    }
    var frame = frameAt(now);
    emit(frame);
    scheduleNextTick(now, frame);
  }

  function stopLoop() {
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
  }

  function startLoop() {
    stopLoop();
    if (emitBlocked) return;
    tick();
  }

  // ---- Watchdog -----------------------------------------------------------

  // Guarded on watchdogArmed because create() on an existing name RESTARTS the
  // period. A session that changes phase every few seconds would otherwise push
  // the fire time out on every transition and the watchdog would never run.
  function armWatchdog() {
    if (watchdogArmed) return;
    try {
      var alarms = chrome.alarms;
      if (!alarms || typeof alarms.create !== 'function') return;
      alarms.create(WATCHDOG_ALARM, { periodInMinutes: WATCHDOG_PERIOD_MINUTES });
      watchdogArmed = true;
    } catch (_e) { /* the watchdog is best-effort */ }
  }

  // Unconditional, unlike arm: module state is gone after an eviction, so this
  // is also what clears an alarm a previous worker generation left behind.
  function disarmWatchdog() {
    watchdogArmed = false;
    try {
      var alarms = chrome.alarms;
      if (!alarms || typeof alarms.clear !== 'function') return;
      var result = alarms.clear(WATCHDOG_ALARM);
      if (result && typeof result.catch === 'function') result.catch(function () {});
    } catch (_e) { /* the watchdog is best-effort */ }
  }

  // ---- Persistence --------------------------------------------------------

  function persistIntent() {
    try {
      var area = chrome.storage && chrome.storage.session;
      if (!area || typeof area.set !== 'function') return;
      // Only watch claims persist. Activity timers and in-flight capability
      // promises do not survive worker eviction, so restoring either would leave
      // a claim that nothing can finish or expire.
      var claimCopy = {};
      var claimKeys = Object.keys(claims);
      for (var c = 0; c < claimKeys.length; c++) {
        if (claimKeys[c].indexOf('watch:') !== 0) continue;
        claimCopy[claimKeys[c]] = claims[claimKeys[c]];
      }
      var record = {};
      record[INTENT_KEY] = {
        animating: animating,
        claims: claimCopy,
        resolved: resolved,
        updatedAt: Date.now()
      };
      var result = area.set(record);
      if (result && typeof result.catch === 'function') result.catch(function () {});
    } catch (_e) { /* persistence is best-effort */ }
  }

  async function readAnimationsEnabled() {
    try {
      var area = chrome.storage && chrome.storage.local;
      if (!area || typeof area.get !== 'function') return true;
      var stored = await area.get(ANIMATIONS_KEY);
      return !(stored && stored[ANIMATIONS_KEY] === false);
    } catch (_e) {
      return true;
    }
  }

  // The tile for the stored choice and what an FSB page resolved it to. An
  // explicit Light or Dark decides on its own; System takes the resolved theme,
  // which is how it follows the OS. Anything else, and System before any page
  // has resolved it, keeps the black tile.
  function tileFor(preference, effective) {
    if (preference === 'light' || preference === 'dark') return preference;
    if (preference === 'system' && (effective === 'light' || effective === 'dark')) return effective;
    return 'dark';
  }

  // The stored theme record, or null when storage cannot be read.
  async function readThemeRecord() {
    try {
      var area = chrome.storage && chrome.storage.local;
      if (!area || typeof area.get !== 'function') return null;
      return (await area.get([THEME_KEY, EFFECTIVE_KEY])) || {};
    } catch (_e) {
      return null;
    }
  }

  async function readTile() {
    var stored = await readThemeRecord();
    return tileFor(stored && stored[THEME_KEY], stored && stored[EFFECTIVE_KEY]);
  }

  // Applies the stored theme and animation choice. The pages ask for it through
  // background.js ('fsbToolbarThemeChanged') each time they copy the theme,
  // because a storage event alone did not move the icon on Safari, and a message
  // also wakes a sleeping worker. Storage holds the truth, so this reads it
  // rather than trusting a change record, and only the latest call applies what
  // it read: a quick Light, Dark, Light lands on Light. A failed read changes
  // nothing.
  function syncPreferences() {
    var call = ++syncCalls;
    return Promise.all([readThemeRecord(), readAnimationsEnabled()]).then(function (read) {
      if (call !== syncCalls || !read[0]) return;
      setAnimationsEnabled(read[1]);
      setThemeTile(tileFor(read[0][THEME_KEY], read[0][EFFECTIVE_KEY]));
    }, function () { /* the icon is presentation-only */ });
  }

  function armPreferenceListener() {
    if (preferenceListenerArmed) return;
    try {
      var changed = chrome.storage && chrome.storage.onChanged;
      if (!changed || typeof changed.addListener !== 'function') return;
      changed.addListener(function (changes, area) {
        // WebKit has shipped storage events with no areaName for storage.local
        // writes (bugs 281644, 290336), so only another named area is ignored.
        if (!changes || (area && area !== 'local')) return;
        if (changes[ANIMATIONS_KEY]) setAnimationsEnabled(changes[ANIMATIONS_KEY].newValue !== false);
        if (changes[THEME_KEY] || changes[EFFECTIVE_KEY]) syncPreferences();
      });
      preferenceListenerArmed = true;
    } catch (_e) { /* preference synchronization is best-effort */ }
  }

  // ---- Page access (Safari) -----------------------------------------------

  // Whether FSB can act on a tab at `url`, as Safari decides when it greys the
  // icon out (hasPermissionToAccessURL:inTab:). No URL is the Start Page or an
  // empty new tab. FSB's own pages are its own. Nothing but http and https is in
  // reach. A website counts once the user has allowed FSB on it. When that
  // cannot be told, FSB counts as able to act, which keeps the black tile.
  async function canActOn(url) {
    if (typeof url !== 'string' || !url) return false;
    var own = chrome.runtime.getURL('');
    if (own && url.indexOf(own) === 0) return true;
    var page;
    try { page = new URL(url); } catch (_e) { return false; }
    if (page.protocol !== 'http:' && page.protocol !== 'https:') return false;
    var permissions = chrome.permissions;
    if (!permissions || typeof permissions.contains !== 'function') return true;
    try {
      // A match pattern takes no port, so the host alone names the site.
      return (await permissions.contains({ origins: [page.protocol + '//' + page.hostname + '/*'] })) !== false;
    } catch (_e) {
      return true;
    }
  }

  // The focused tab's verdict, or null when there is no tab to judge. A focus
  // event names its window; anything else asks after the window the user last
  // focused, which an agent working in a window behind it does not change.
  async function readPageAccess(windowId) {
    var query = typeof windowId === 'number'
      ? { active: true, windowId: windowId }
      : { active: true, lastFocusedWindow: true };
    var tabs = await chrome.tabs.query(query);
    var tab = Array.isArray(tabs) ? tabs[0] : null;
    return tab ? canActOn(tab.url) : null;
  }

  // Reads the focused tab and shows the tile it calls for. Only the latest call
  // applies what it read, so a quick run of tab switches lands on the last one,
  // and a failed read, or no tab, keeps the tile on screen. init waits for the
  // read in flight (accessPending), so a worker woken on a new tab paints the
  // lifted tile with its first frame.
  function refreshPageAccess(windowId) {
    if (!tracksPageAccess || unavailable) return Promise.resolve();
    var call = ++accessCalls;
    var read = readPageAccess(windowId).then(function (canAct) {
      if (call === accessCalls && typeof canAct === 'boolean') setPageAccess(canAct);
    }, function () { /* the icon is presentation-only */ }).then(function () {
      if (accessPending === read) accessPending = null;
    });
    accessPending = read;
    return read;
  }

  // Registered while the module loads, the first time the worker runs, so that
  // Safari wakes the worker for each of these events. A missing event is
  // skipped rather than failing the rest.
  function armPageAccess() {
    var listen = function (event, fn) {
      try {
        if (event && typeof event.addListener === 'function') event.addListener(fn);
      } catch (_e) { /* tracking is best-effort */ }
    };
    listen(chrome.tabs.onActivated, function () { refreshPageAccess(); });
    listen(chrome.tabs.onUpdated, function (_tabId, change, tab) {
      if (!change || (change.url === undefined && change.status === undefined)) return;
      if (tab && tab.active === false) return;
      refreshPageAccess();
    });
    var windows = chrome.windows;
    if (windows) {
      var none = typeof windows.WINDOW_ID_NONE === 'number' ? windows.WINDOW_ID_NONE : -1;
      listen(windows.onFocusChanged, function (windowId) {
        // Focus left Safari; the window that gets it next reports itself.
        if (typeof windowId !== 'number' || windowId === none) return;
        refreshPageAccess(windowId);
      });
    }
    var permissions = chrome.permissions;
    if (permissions) {
      listen(permissions.onAdded, function () { refreshPageAccess(); });
      listen(permissions.onRemoved, function () { refreshPageAccess(); });
    }
  }

  // Tab ids are stable within a browser session, which is exactly the scope of
  // the session store the claims came from -- but a tab can close while the
  // worker is evicted, so its claim has to be swept on the way back up.
  async function pruneClosedTabClaims() {
    try {
      if (!chrome.tabs || typeof chrome.tabs.query !== 'function') return;
      var open = await chrome.tabs.query({});
      var alive = Object.create(null);
      for (var i = 0; i < open.length; i++) alive[String(open[i].id)] = true;
      var keys = Object.keys(claims);
      for (var j = 0; j < keys.length; j++) {
        var id = keys[j].slice(keys[j].indexOf(':') + 1);
        if (id !== 'global' && !alive[id]) {
          clearActivity(keys[j]);
          delete capabilityCounts[keys[j]];
          delete claims[keys[j]];
        }
      }
    } catch (_e) { /* pruning is best-effort */ }
  }

  async function readIntent() {
    try {
      var area = chrome.storage && chrome.storage.session;
      if (!area || typeof area.get !== 'function') return null;
      var stored = await area.get(INTENT_KEY);
      var value = stored && stored[INTENT_KEY];
      return value && typeof value === 'object' ? value : null;
    } catch (_e) {
      return null;
    }
  }

  // ---- Transitions --------------------------------------------------------

  // Every state owns a distinct visual form, so a transition is always a form
  // change and there is no visual position worth carrying across it -- each one
  // starts at frame 0.
  function startAnimation(next) {
    if (!animationsEnabled || !STATES[next] || !STATES[next].animated) return;
    resolved = next;
    animating = true;
    armWatchdog();
    persistIntent();
    if (next === 'ring' && !framesFor(next) && staticFrames[tile]) {
      emit(staticFrames[tile]['ring:kickoff']);
    }
    playFrames(next);
  }

  // Runs `state`'s loop on the tile on screen, building that tile's frames first
  // when it has none yet. The clock starts WITH the loop, never before it.
  // Setting it earlier let the frame build eat into the cycle: the first showing
  // of a state began mid-animation, and a bounded hold was short by the build's
  // duration.
  function playFrames(state) {
    if (framesFor(state)) {
      startTime = Date.now();
      startLoop();
      queueMotionNotify();
      return;
    }
    var name = tile;
    ensureAnimatedFrames(state, name).then(function () {
      // A tile switch during the build restarts the loop itself.
      if (!animating || resolved !== state || tile !== name) return;
      startTime = Date.now();
      startLoop();
      queueMotionNotify();
    }).catch(function () { /* reported by ensureAnimatedFrames */ });
  }

  // A bounded form has said its piece. The claim survives -- the icon simply
  // stops repainting and rests on the frame that claim settles to.
  function settleAnimation() {
    stopLoop();
    disarmWatchdog();
    animating = false;
    persistIntent();
    emit(staticFrame());
  }

  function stopAnimation() {
    var changed = animating || resolved !== null;
    stopLoop();
    disarmWatchdog();
    animating = false;
    resolved = null;
    if (changed) persistIntent();
    emit(staticFrame());
    queueMotionNotify();
  }

  // ---- Claims -------------------------------------------------------------

  function tabKey(tabId) {
    return (tabId === undefined || tabId === null || !Number.isFinite(Number(tabId)))
      ? 'global'
      : String(Number(tabId));
  }

  function topClaim() {
    var best = null;
    var bestRank = 0;
    var keys = Object.keys(claims);
    for (var i = 0; i < keys.length; i++) {
      var rank = RANK[claims[keys[i]]] || 0;
      if (rank > bestRank) {
        bestRank = rank;
        best = claims[keys[i]];
      }
    }
    return best;
  }

  // Only a change in the WINNER repaints. Several tabs claiming the same state
  // resolve to one animation, so the per-trigger rearm loop cannot restart it.
  function applyResolved() {
    if (!animationsEnabled) return;
    var next = topClaim();
    if (next === resolved) return;
    if (next === null) stopAnimation();
    else startAnimation(next);
  }

  function setClaim(key, state) {
    var had = Object.prototype.hasOwnProperty.call(claims, key) ? claims[key] : null;
    var want = state || null;
    // A removal can be a no-op in memory while still overriding a persisted
    // claim that init() has not restored yet.
    if (!ready) preReadyClaimKeys[key] = true;
    if (had === want) return;
    if (want) claims[key] = want; else delete claims[key];
    if (want) claimSince[key] = Date.now(); else delete claimSince[key];
    queueMotionNotify();
    if (!ready) return;
    persistIntent();
    if (animationsEnabled) applyResolved();
  }

  function setAnimationsEnabled(isEnabled) {
    var next = isEnabled !== false;
    if (animationsEnabled === next) return;
    animationsEnabled = next;
    queueMotionNotify();
    if (!ready || unavailable) return;
    if (!animationsEnabled) {
      // Preserve claims so re-enabling immediately restores the correct winner,
      // but match the existing disabled-Autopilot appearance: static idle.
      stopAnimation();
      return;
    }
    applyResolved();
  }

  // The tile the icon should show: the theme's, except that on Safari the black
  // tile gives way to its lifted twin while FSB cannot act on the focused tab.
  // The white tile keeps its letters on such a tab, so it has no twin.
  function screenTile() {
    return themeTile === 'dark' && pageAccess === false ? 'lifted' : themeTile;
  }

  function setThemeTile(next) {
    themeTile = next;
    themeExplicit = true;
    showTile(screenTile(), false);
  }

  function setPageAccess(canAct) {
    if (pageAccess === canAct) return;
    pageAccess = canAct;
    showTile(screenTile(), true);
  }

  // A switch renders the new tile's resting frames before showing anything, so
  // the icon never goes blank, and lands only if it is still the one wanted: a
  // quick Light, Dark, Light lands on whichever came last. On a theme switch a
  // running animation restarts its cycle on the new tile; the restart reaches the
  // status pill with the new start time, so the two stay in step. A page-access
  // swap (keepClock) comes with every tab switch, so it renders the running
  // state's frames on the new tile too, then carries on from the same clock:
  // neither the icon nor the pill starts its cycle over.
  function showTile(next, keepClock) {
    wantedTile = next;
    if (!ready || unavailable) {
      // init renders whichever tile is current when it gets there.
      tile = next;
      return;
    }
    if (tile === next) return;
    var running = keepClock && animating && resolved ? resolved : null;
    var rendered = staticFrames[next] ? Promise.resolve() : buildStaticCache(next);
    if (running) rendered = rendered.then(function () { return ensureAnimatedFrames(running, next); });
    rendered.then(function () {
      if (wantedTile !== next || tile === next) return;
      tile = next;
      if (animating && resolved) {
        if (resolved === running && startTime && framesFor(resolved)) {
          startLoop();
        } else {
          stopLoop();
          playFrames(resolved);
        }
      } else {
        emit(staticFrame());
      }
    }, function (e) {
      console.error('[FSB] action icon: could not render the ' + next + ' tile:', e && e.message);
    });
  }

  // ---- Public API ---------------------------------------------------------

  // Resting frames for the tile on screen, retried until that tile has them, so
  // a switch made while they render still lands. False means the icon is off.
  async function buildRestingFrames() {
    try {
      while (!staticFrames[tile]) await buildStaticCache(tile);
      return true;
    } catch (e) {
      unavailable = true;
      // repair() no-ops once unavailable, so a beat left armed by an earlier
      // generation would wake the worker forever with nothing to do.
      disarmWatchdog();
      console.error('[FSB] action icon: base frames failed to render, icon disabled:', e && e.message);
      return false;
    }
  }

  function init(options) {
    if (initPromise) return initPromise;
    initPromise = (async function () {
      if (typeof OffscreenCanvas === 'undefined'
          || typeof createImageBitmap !== 'function'
          || typeof chrome === 'undefined'
          || !chrome.action
          || typeof chrome.action.setIcon !== 'function') {
        unavailable = true;
        disarmWatchdog();
        console.error('[FSB] action icon: canvas or chrome.action missing, staying on the manifest icon');
        return;
      }
      // On Safari, read the focused tab alongside the stored choices below.
      refreshPageAccess();
      if (options && typeof options.hasLiveSession === 'function') {
        liveSessionProbe = options.hasLiveSession;
      }
      animationsEnabled = await readAnimationsEnabled();
      armPreferenceListener();
      var storedTile = await readTile();
      // A switch that arrived during the read is newer than what it returned.
      if (!themeExplicit) themeTile = storedTile;
      // The focused tab's verdict comes first, so a worker woken on a new tab
      // paints the lifted tile rather than the black one. Nothing waits here on
      // Chrome, which reads no tab.
      while (accessPending) await accessPending;
      tile = wantedTile = screenTile();
      if (!(await buildRestingFrames())) return;
      var intent = await readIntent();
      if (intent) {
        // Only the claims are read back. Fields an older build stored beside
        // them are ignored, and the next write replaces the whole record.
        if (intent.claims && typeof intent.claims === 'object') {
          var storedKeys = Object.keys(intent.claims);
          for (var s = 0; s < storedKeys.length; s++) {
            var sk = storedKeys[s];
            // Capability claims never survive their owning promise or worker.
            // Ignore any stale record written by an older worker generation.
            if (sk.indexOf('capability:') === 0) continue;
            // So do asks: the sheet that made one died with the old worker.
            if (sk.indexOf('ask:') === 0) continue;
            // A call that raced this init already holds the truth for its key.
            if (Object.prototype.hasOwnProperty.call(preReadyClaimKeys, sk)) continue;
            if (STATES[intent.claims[sk]]) claims[sk] = intent.claims[sk];
          }
        }
      }
      await pruneClosedTabClaims();
      var live = true;
      if (liveSessionProbe) {
        try { live = liveSessionProbe() === true; } catch (_e) { live = false; }
      }
      // A session claim cannot outlive the session that made it. Watch claims
      // can: the trigger runtime owns them and restores them independently.
      if (!live) {
        var liveKeys = Object.keys(claims);
        for (var l = 0; l < liveKeys.length; l++) {
          if (liveKeys[l].indexOf('session:') === 0) delete claims[liveKeys[l]];
        }
      }
      // A switch during the reads above can leave the tile on screen without its
      // resting frames; render them before going ready, once any tab read that
      // a waking event started has said which tile that is.
      while (accessPending) await accessPending;
      if (!staticFrames[tile] && !(await buildRestingFrames())) return;
      ready = true;
      preReadyClaimKeys = null;
      // Restart from frame 0 rather than resuming mid-cycle; this matches the
      // overlay being destroyed and recreated on a page reload.
      resolved = null;
      var initial = topClaim();
      if (initial && animationsEnabled) startAnimation(initial);
      else stopAnimation();
      persistIntent();
    })();
    return initPromise;
  }

  // Single drive point. Callers classify the tool with resolveIconActivity()
  // (extension/ai/tool-definitions.js) and report what kind of work is running.
  //
  // A tool call is instantaneous, so the claim DECAYS: each call on a tab
  // refreshes its own expiry, and endActivity cuts it short. That is why the
  // icon no longer depends on visual-session lifecycle -- read-only tools never
  // open a session at all, and making them do so would put the on-page overlay
  // up on every read_page.
  //
  // `owner` says whose work it is: the session id of an autopilot run, or the id
  // of an outside agent. The latest call in a tab is the one that counts.
  function noteActivity(tabId, activity, owner) {
    if (unavailable) return;
    // Ring is deliberately unavailable through generic activity reporting.
    // Only a balanced capability lifecycle may create a Ring claim.
    if (activity !== 'orbit' && activity !== 'sweep') return;
    var key = 'session:' + tabKey(tabId);
    clearActivity(key);
    activities[key] = {
      owner: owner,
      timer: setTimeout(function () {
        delete activities[key];
        setClaim(key, null);
      }, ACTIVITY_TTL_MS)
    };
    setClaim(key, activity);
  }

  // The work of `owner` is over, so what it still holds rests now and not at the
  // end of its 60 seconds. A tab somebody else has worked in since keeps moving.
  // An agent that never says it is done is left to the expiry above.
  function endActivity(owner) {
    if (!owner) return;
    Object.keys(activities).forEach(function (key) {
      if (activities[key].owner !== owner) return;
      clearActivity(key);
      setClaim(key, null);
    });
  }

  function clearActivity(key) {
    if (!activities[key]) return;
    clearTimeout(activities[key].timer);
    delete activities[key];
  }

  // Capability invokes are durations, not activity pulses. Reference counts
  // balance overlapping invokes on one tab, while per-tab claims ensure one
  // completion cannot clear an invoke that is still running elsewhere.
  function beginCapability(tabId) {
    if (unavailable) return;
    var key = 'capability:' + tabKey(tabId);
    var count = capabilityCounts[key] || 0;
    capabilityCounts[key] = count + 1;
    if (count === 0) setClaim(key, 'ring');
  }

  function endCapability(tabId) {
    var key = 'capability:' + tabKey(tabId);
    var count = capabilityCounts[key] || 0;
    if (count <= 0) return;
    if (count > 1) {
      capabilityCounts[key] = count - 1;
      return;
    }
    delete capabilityCounts[key];
    if (unavailable) {
      delete claims[key];
      return;
    }
    setClaim(key, null);
  }

  // Keyed per tab, because the count that feeds this is per tab. A single global
  // flag turned "tab B stopped watching" into "nothing is watching" while tab A
  // still was, and each flip cost a full breathe.
  // A watch claim is a STATE, not an activity pulse, so it carries no expiry --
  // only disarming it or closing its tab takes it away.
  function setWatching(isWatching, tabId) {
    if (unavailable) return;
    setClaim('watch:' + tabKey(tabId), isWatching === true ? 'breathe' : null);
  }

  // The page shows the typed-login sheet. A state, not a pulse: it lasts until
  // the sheet is answered or closed.
  function setAsking(tabId, isAsking) {
    if (unavailable) return;
    setClaim('ask:' + tabKey(tabId), isAsking === true ? 'ask' : null);
  }

  // A closed tab cannot still be acting, invoking a capability, or watching.
  function dropTab(tabId) {
    var suffix = ':' + tabKey(tabId);
    var keys = Object.keys(claims);
    var changed = false;
    for (var i = 0; i < keys.length; i++) {
      if (keys[i].length >= suffix.length
          && keys[i].slice(keys[i].length - suffix.length) === suffix) {
        clearActivity(keys[i]);
        delete capabilityCounts[keys[i]];
        delete claims[keys[i]];
        delete claimSince[keys[i]];
        changed = true;
      }
    }
    if (!changed) return;
    queueMotionNotify();
    if (!ready || unavailable) return;
    persistIntent();
    applyResolved();
  }

  // Watchdog entry point. A worker killed mid-cycle leaves the icon frozen on
  // its last frame because action state lives in the browser process; this
  // re-derives the intended frame and revives the loop when one is owed.
  function repair() {
    if (unavailable || !initPromise) return Promise.resolve();
    return initPromise.then(function () {
      if (unavailable || !ready) return;
      lastEmitted = null;
      if (!animationsEnabled) {
        stopAnimation();
        return;
      }
      if (animating && resolved && STATES[resolved]) {
        // A loop that already has a clock on this worker carries on from where
        // it is, so the beat never jumps the icon or the status pill back to
        // frame 0. A fresh worker has no clock yet and starts the loop over.
        if (framesFor(resolved) && startTime) startLoop();
        else playFrames(resolved);
      } else {
        // Nothing is owed, so the beat that woke us retires itself here. This is
        // also the self-heal for an alarm stranded by an earlier generation.
        stopLoop();
        disarmWatchdog();
        emit(staticFrame());
      }
    }).catch(function () { /* the icon is presentation-only */ });
  }

  // ---- Motion for the on-page status pill ---------------------------------

  // The form this tab's own claims resolve to, and when it began. When the icon
  // is showing that same form, its own clock is the start time, so the pill and
  // the icon sit at the same point in the cycle.
  function getMotion(tabId) {
    if (unavailable || !animationsEnabled) return null;
    var tab = tabKey(tabId);
    if (tab === 'global') return null;
    var best = null;
    var bestKey = null;
    var prefixes = ['watch:', 'capability:', 'session:'];
    for (var i = 0; i < prefixes.length; i++) {
      var key = prefixes[i] + tab;
      var state = claims[key];
      if (state && STATES[state] && (!best || RANK[state] > RANK[best])) {
        best = state;
        bestKey = key;
      }
    }
    if (!best) return null;
    // A claim restored from storage has no recorded start; it begins now.
    if (!claimSince[bestKey]) claimSince[bestKey] = Date.now();
    // Until this form's frames are built, the icon's clock still belongs to the
    // form it is leaving, so the pill takes the claim's own start meanwhile.
    var startedAt = animating && resolved === best && startTime && framesFor(best)
      ? startTime : claimSince[bestKey];
    return { form: STATES[best].form, startedAt: startedAt };
  }

  function onMotionChange(listener) {
    if (typeof listener === 'function') motionListeners.push(listener);
  }

  // Batched to one pass per turn: a claim change and the clock that follows it
  // usually land together.
  function queueMotionNotify() {
    if (!motionListeners.length || motionNotifyQueued) return;
    motionNotifyQueued = true;
    Promise.resolve().then(flushMotionNotify);
  }

  function flushMotionNotify() {
    motionNotifyQueued = false;
    var tabs = Object.create(null);
    Object.keys(claims).forEach(function (key) { tabs[key.slice(key.indexOf(':') + 1)] = true; });
    Object.keys(motionTabsSent).forEach(function (tab) { tabs[tab] = true; });
    var sent = Object.create(null);
    Object.keys(tabs).forEach(function (tab) {
      if (tab === 'global') return;
      var motion = getMotion(Number(tab));
      if (motion) sent[tab] = true;
      for (var i = 0; i < motionListeners.length; i++) {
        try { motionListeners[i](Number(tab), motion); } catch (_e) { /* the pill is presentation-only */ }
      }
    });
    motionTabsSent = sent;
  }

  // Safari wakes the worker only for events whose listeners were added while it
  // first ran, so page-access tracking is armed here, as the module loads.
  if (tracksPageAccess) armPageAccess();

  globalThis.fsbActionIcon = Object.freeze({
    init: init,
    noteActivity: noteActivity,
    endActivity: endActivity,
    beginCapability: beginCapability,
    endCapability: endCapability,
    setWatching: setWatching,
    setAsking: setAsking,
    setAnimationsEnabled: setAnimationsEnabled,
    syncPreferences: syncPreferences,
    dropTab: dropTab,
    repair: repair,
    getMotion: getMotion,
    onMotionChange: onMotionChange
  });
})();
