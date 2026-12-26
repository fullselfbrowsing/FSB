/**
 * Session playback page.
 *
 * Plays back a page recording of an automation session like a video: each
 * tab the session acted on is a track rendered by the PhantomStream player
 * (an inert, script-free mirror), with one shared timeline of agent actions,
 * navigations and gaps. Nothing here re-runs an action or talks to a site;
 * the only network traffic is the page's own images and stylesheets. FSB's
 * own overlays are drawn into the mirror from the recording
 * (recording-player-overlays.js), and the "Show FSB overlays" switch hides
 * them. The "Load page images" switch is hidden, so images always load.
 *
 * Route: ui/recording-player.html?session=<history session id>
 * Append &autoplay=1 to start playback as soon as the initial frame loads.
 */
(function () {
  'use strict';

  var kit = globalThis.FsbRecordingPlayerKit;
  var lib = globalThis.FsbRecordingPlayerLib;
  var overlays = globalThis.FsbRecordingPlayerOverlays;
  var store = globalThis.FsbPageRecordingStore;
  var previews = globalThis.FsbRecordingPreview.create({ store: store });
  var locale = globalThis.fsbUiLocale;
  var storage = globalThis.chrome?.storage;

  var ASSETS_PREF_KEY = 'fsb-player-load-assets';
  var OVERLAYS_PREF_KEY = 'fsb-player-overlays';
  var SPEED_PREF_KEY = 'fsb-player-speed';
  var THEME_PREF_KEY = 'fsb-theme';
  var SEEK_STEP_MS = 5000;
  var ACTION_LEAD_MS = 300;
  var RAIL_PAGE_SIZE = 20;
  var route = new URLSearchParams(location.search);
  var sessionId = route.get('session') || '';
  var autoplay = route.get('autoplay') === '1';

  // English source -> catalog key (copy_ + first 10 hex of sha256(english)).
  var COPY = {
    loading: ['copy_0f0309db88', 'Loading recording…'],
    missing: ['copy_3e6af86b93', 'No recording was found for this session.'],
    failed: ['copy_3e0a806bfa', 'Could not load this recording.'],
    live: ['copy_00b3e86690', 'This session is still recording. Playback shows it up to now.'],
    truncated: ['copy_f5a13d552c', 'This recording was cut short because it reached its size limit.'],
    notStarted: ['copy_e7869cc29f', 'This tab opens later in the session.'],
    tab: ['copy_c867f88b72', 'Tab $NUMBER$'],
    play: ['copy_436e61016e', 'Play'],
    pause: ['copy_858e4ba7a2', 'Pause'],
    fullscreen: ['copy_674fe2acd0', 'Full screen'],
    exitFullscreen: ['copy_897e0cf78b', 'Exit full screen'],
    recording: ['copy_80e8dd1a5a', 'Recording'],
    expires: ['copy_59700a1c28', 'Expires $WHEN$'],
    soon: ['copy_a5dcfef99b', 'Expires soon'],
    autopilot: ['copy_0c62cfcf5c', 'Autopilot'],
    unknownTask: ['copy_a5fbb5c6ed', 'Unknown task'],
    gap: ['copy_aeeb67ebe9', 'Nothing was recorded here: $REASON$'],
    reasonRestricted: ['copy_367f587bcc', 'a browser page FSB cannot record'],
    reasonNotHtml: ['copy_89a5dfdec6', 'this is not a web page'],
    reasonBlocked: ['copy_d2d36106ed', 'the page blocked recording'],
    reasonTooLarge: ['copy_3cb5448220', 'the page was too large to record'],
    reasonFull: ['copy_83a4a6f0f6', 'the recording reached its size limit'],
    reasonBehind: ['copy_b4dbe83fcc', 'the recorder fell behind'],
    reasonUnknown: ['copy_cd9603f2cf', 'recording paused']
  };

  var GAP_REASONS = {
    'restricted-page': 'reasonRestricted',
    'not-html': 'reasonNotHtml',
    'inject-blocked': 'reasonBlocked',
    'snapshot-too-large': 'reasonTooLarge',
    'recording-full': 'reasonFull',
    'backpressure': 'reasonBehind',
    // The vault's read guard could not clear a batch, so the page stopped.
    'scrub-failed': 'reasonUnknown'
  };

  var $ = function (id) { return document.getElementById(id); };
  var els = {
    header: $('rpHeader'),
    player: $('rpPlayer'),
    footnote: $('rpFootnote'),
    rail: $('rpRail'),
    sessions: $('rpSessions'),
    railEmpty: $('rpRailEmpty'),
    more: $('rpShowMore'),
    subtitle: $('rpSubtitle'),
    loadAssets: $('rpLoadAssets'),
    showOverlays: $('rpShowOverlays'),
    notice: $('rpNotice'),
    tabs: $('rpTabs'),
    follow: $('rpFollow'),
    stage: $('rpStage'),
    slate: $('rpSlate'),
    slateText: $('rpSlateText'),
    empty: $('rpEmpty'),
    emptyText: $('rpEmptyText'),
    captionText: $('rpCaptionText'),
    captionTool: $('rpCaptionTool'),
    prev: $('rpPrev'),
    play: $('rpPlay'),
    playIcon: $('rpPlayIcon'),
    next: $('rpNext'),
    time: $('rpTime'),
    markers: $('rpMarkers'),
    scrub: $('rpScrub'),
    speed: $('rpSpeed'),
    fullscreen: $('rpFullscreen'),
    fullscreenIcon: $('rpFullscreenIcon'),
    fsExit: $('rpFsExit'),
    fsCard: $('rpFsCard'),
    fsClient: $('rpFsClient'),
    fsStatus: $('rpFsStatus'),
    fsDetail: $('rpFsDetail')
  };

  var catalog = null;
  var catalogVersion = 0;
  var refreshTimer;
  var railLimit = RAIL_PAGE_SIZE;
  var sessionCards = new Map();
  var focusBeforeFullscreen = null;
  var fullscreenPending = false;
  var idleTimer;
  var scrubPointer = null;
  var clockFrame = null;
  var clockAnchor = null;

  var model = {
    recording: null,
    t0: 0,
    duration: 0,
    tracks: [], // { trackId, label, origin, offset, firstT, lastT, events, container, player, chip }
    markers: [], // store markers, t made relative to t0
    actions: [], // action-start markers
    active: null,
    follow: true,
    pinned: null,
    playing: false,
    speed: 2,
    position: 0
  };

  function say(id, subs) {
    var entry = COPY[id];
    if (!entry) return '';
    if (locale && typeof locale.text === 'function') return locale.text(entry[0], entry[1], subs);
    return entry[1].replace(/\$([A-Z_]+)\$/g, function (all, name) {
      var key = name.toLowerCase();
      return subs && subs[key] != null ? String(subs[key]) : all;
    });
  }

  // ---------------------------------------------------------------------------
  // Theme (same preference the Control Panel writes)
  // ---------------------------------------------------------------------------

  function applyTheme() {
    var pref = 'system';
    try { pref = localStorage.getItem(THEME_PREF_KEY) || 'system'; } catch (_error) { /* default */ }
    var dark = pref === 'dark' ||
      (pref !== 'light' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
  }

  // ---------------------------------------------------------------------------
  // Formatting
  // ---------------------------------------------------------------------------

  function language() {
    return locale ? locale.current() : document.documentElement.lang;
  }

  function showEmpty(text) {
    els.emptyText.textContent = text;
    els.empty.hidden = false;
  }

  function showNotice(text) {
    els.notice.textContent = text;
    els.notice.hidden = !text;
  }

  // ---------------------------------------------------------------------------
  // Session list
  // ---------------------------------------------------------------------------

  function span(className, text) {
    var el = document.createElement('span');
    el.className = className;
    el.textContent = text || '';
    return el;
  }

  function createSessionCard(row) {
    var root = document.createElement('div');
    root.className = 'rp-session';
    var link = document.createElement('a');
    link.className = 'rp-session-title';
    var poster = span('rp-poster');
    var globe = span('fa-solid fa-globe');
    globe.setAttribute('aria-hidden', 'true');
    var posterSite = span('rp-poster-site');
    posterSite.setAttribute('aria-hidden', 'true');
    posterSite.translate = false;
    var mirror = span('rp-preview');
    var duration = span('rp-duration');
    var cut = span('rp-cut fa-solid fa-scissors');
    cut.setAttribute('role', 'img');
    poster.append(globe, posterSite, mirror, duration, cut);
    var meta = span('rp-session-meta');
    var host = span('rp-meta-site');
    host.translate = false;
    var size = span('rp-session-size');
    var expiryLabel = span('rp-session-expiry');
    meta.append(host, size, expiryLabel);
    duration.id = 'duration-' + row.id;
    meta.id = 'meta-' + row.id;
    cut.id = 'cut-' + row.id;
    root.append(poster, link, meta);
    return { id: row.id, root, link, poster, posterSite, mirror, duration, cut, meta, host, size, expiryLabel };
  }

  function updateSessionCard(card, row) {
    var history = catalog.history.get(row.historySessionId);
    var title = (history && history.task) || say('unknownTask');
    var live = row.status === store.STATUS_RECORDING;
    var link = card.link;
    // Picking a card is a request to watch it, so the next session starts playing.
    link.href = 'recording-player.html?session=' + encodeURIComponent(row.historySessionId) + '&autoplay=1';
    link.textContent = link.title = title;
    link.setAttribute('aria-describedby', card.duration.id + ' ' + card.meta.id + (row.truncated ? ' ' + card.cut.id : ''));
    card.duration.textContent = live ? say('recording') : lib.clock(lib.recordingDuration(row));
    card.duration.classList.toggle('is-live', live);
    card.cut.hidden = !row.truncated;
    card.cut.title = say('truncated');
    card.cut.setAttribute('aria-label', card.cut.title);
    card.size.textContent = lib.formatSize(row.bytes, language());
    var expiry = lib.expiryParts(lib.expiresAt(row, history, catalog.retentionDays), Date.now());
    card.expiryLabel.textContent = !expiry ? '' : expiry.soon ? say('soon') : say('expires', {
      when: new Intl.RelativeTimeFormat(language()).format(expiry.value, expiry.unit)
    });
    var markerCount = row.markerCount || 0;
    if (card.markerCount !== markerCount) {
      card.markerCount = markerCount;
      store.readMarkers(row.id).then(lib.siteOf).then(function (site) {
        if (card.markerCount === markerCount) card.posterSite.textContent = card.host.textContent = card.host.title = site;
      }).catch(function () { /* The recording can be deleted while the rail refreshes. */ });
    }
    if (card.chunkCount !== row.chunkCount) {
      card.chunkCount = row.chunkCount;
      previews.refresh(card);
    }
  }

  function renderRail() {
    var rows = lib.pickSessions(catalog.rows, catalog.history, sessionId);
    var visible = rows.slice(0, railLimit);
    var ids = new Set(visible.map(row => row.id));
    sessionCards.forEach(function (card, id) {
      if (ids.has(id)) return;
      previews.unobserve(card);
      card.root.remove();
      sessionCards.delete(id);
    });
    var next = els.sessions.firstElementChild;
    visible.forEach(function (row) {
      var card = sessionCards.get(row.id);
      if (!card) {
        card = createSessionCard(row);
        sessionCards.set(row.id, card);
        previews.observe(card);
      }
      if (card.root !== next) {
        if (card.root.isConnected && els.sessions.moveBefore) {
          els.sessions.moveBefore(card.root, next);
        } else {
          var restoreFocus = document.activeElement === card.link;
          els.sessions.insertBefore(card.root, next);
          if (restoreFocus) card.link.focus({ preventScroll: true });
        }
      }
      next = card.root.nextElementSibling;
      updateSessionCard(card, row);
    });
    els.railEmpty.hidden = rows.length > 0;
    els.more.hidden = rows.length <= railLimit;
  }

  function renderCatalog() {
    var entry = catalog.history.get(sessionId);
    var when = entry && entry.startTime ? new Date(entry.startTime).toLocaleString(language()) : '';
    els.subtitle.textContent = [entry && entry.task, when].filter(Boolean).join(' · ');
    els.fsClient.textContent = (entry && entry.mcpClient) || say('autopilot');
    renderRail();
  }

  async function refreshCatalog() {
    var version = ++catalogVersion;
    var [rows, bag] = await Promise.all([
      store.listRecordings(),
      storage?.local?.get(['fsbSessionIndex', 'fsbMcpSessionRetentionDays']).catch(function () { return {}; })
    ]);
    if (version === catalogVersion) {
      var entries = Array.isArray(bag?.fsbSessionIndex) ? bag.fsbSessionIndex : [];
      catalog = {
        rows: rows,
        history: new Map(entries.filter(function (e) { return e && e.id; }).map(function (e) { return [e.id, e]; })),
        retentionDays: bag?.fsbMcpSessionRetentionDays
      };
      renderCatalog();
    }
    return rows;
  }

  function recordingSetChanged(change) {
    if (!change) return false;
    var before = change.oldValue || {};
    var after = change.newValue || {};
    var ids = Object.keys(after);
    return ids.length !== Object.keys(before).length || ids.some(function (id) {
      return !before[id] || before[id].recordingId !== after[id].recordingId || before[id].state !== after[id].state;
    });
  }

  function watchCatalog() {
    els.more.addEventListener('click', function () {
      var firstNew = railLimit;
      railLimit += RAIL_PAGE_SIZE;
      renderRail();
      els.sessions.children[firstNew]?.querySelector('a')?.focus();
    });
    storage?.onChanged?.addListener(function (changes, area) {
      if (area !== 'local') return;
      if (!changes.fsbMcpSessionRetentionDays && !changes.fsbSessionIndex && !recordingSetChanged(changes.fsbPageRecordingIndex)) return;
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(function () {
        refreshCatalog().catch(function () { /* Keep the last available list. */ });
      }, 150);
    });
  }

  // Load track events only for the recording being watched.
  async function load() {
    if (!kit || !store) {
      showEmpty(say('missing'));
      return;
    }
    watchCatalog();
    var recording = lib.pickRecordingFor(await refreshCatalog(), sessionId);
    if (!recording) {
      showEmpty(say('missing'));
      return;
    }
    model.recording = recording;
    if (recording.status === store.STATUS_RECORDING) showNotice(say('live'));
    else if (recording.truncated) showNotice(say('truncated'));

    var markers = await store.readMarkers(recording.id);
    var trackIds = Object.keys(recording.tracks || {}).sort(function (a, b) {
      return (recording.tracks[a].startedAt || 0) - (recording.tracks[b].startedAt || 0);
    });
    var tracks = [];
    for (var i = 0; i < trackIds.length; i++) {
      var events = await store.readTrackEvents(recording.id, trackIds[i]);
      var snapshots = events.filter(function (e) {
        return e && e.type === kit.STREAM.SNAPSHOT && typeof e.payload?.html === 'string';
      }).map(function (e) { return e.payload; });
      if (!snapshots.length) continue;
      tracks.push({
        trackId: trackIds[i],
        events: events,
        snapshots: snapshots,
        firstT: events[0].t,
        lastT: events[events.length - 1].t,
        overlays: overlays
          ? overlays.timeline(events, kit.STREAM.OVERLAY, events[0].t)
          : { defs: new Map(), frames: [] }
      });
    }
    if (!tracks.length) {
      showEmpty(say('missing'));
      return;
    }
    model.t0 = Math.min(...tracks.map(track => track.firstT));
    var end = Math.max(...tracks.map(track => track.lastT));
    for (const marker of markers) {
      if (!Number.isFinite(marker.t)) continue;
      model.t0 = Math.min(model.t0, marker.t);
      end = Math.max(end, marker.t);
    }
    model.duration = end - model.t0;
    model.markers = markers.map(function (marker) {
      return Object.assign({}, marker, { at: marker.t - model.t0 });
    });
    model.actions = model.markers.filter(function (marker) { return marker.kind === 'action-start'; });
    tracks.forEach(function (track, index) {
      track.offset = track.firstT - model.t0;
      track.end = track.lastT - model.t0;
      track.actions = model.actions.filter(marker => marker.trackId === track.trackId);
      track.gaps = model.markers.filter(marker => marker.trackId === track.trackId &&
        (marker.kind === 'gap' || marker.kind === 'navigation'));
      track.label = say('tab', { number: index + 1 });
      var nav = model.markers.find(function (m) { return m.kind === 'navigation' && m.trackId === track.trackId; });
      track.origin = nav && nav.data ? lib.originOf(nav.data.url) : '';
    });
    var lastVisual = Math.max(...tracks.map(track => track.end));
    model.tailGaps = model.markers.filter(marker => marker.at >= lastVisual &&
      (marker.kind === 'gap' || marker.kind === 'navigation'));
    model.tracks = tracks;
    buildMarkers();
    createPlayers();
    await seekTo(0);
    els.empty.hidden = true;
    if (autoplay && model.duration > 0) await togglePlay();
    buildTabs();
    enableControls();
  }

  // ---------------------------------------------------------------------------
  // Players
  // ---------------------------------------------------------------------------

  function sizeTrack(track, snapshot) {
    var size = lib.snapshotSize(snapshot);
    track.container.style.setProperty('--rp-page-w', size.width + 'px');
    track.container.style.setProperty('--rp-page-h', size.height + 'px');
  }

  function createPlayers() {
    model.tracks.forEach(function (track) {
      if (track.player) {
        try { track.player.destroy(); } catch (_error) { /* already gone */ }
      }
      if (!track.container) {
        track.container = document.createElement('div');
        track.container.className = 'rp-track';
        track.container.hidden = true;
        els.stage.appendChild(track.container);
      }
      // The recorded overlays stand in for the kit's simplified glow and label.
      track.container.classList.toggle('rp-has-overlays', track.overlays.frames.length > 0);
      sizeTrack(track, track.snapshots[0]);
      track.player = kit.createPlayer({
        container: track.container,
        recording: track.events,
        inert: true,
        loadAssets: els.loadAssets.checked,
        logger: { info: function () {}, warn: function () {}, error: function () {} }
      });
      track.render = { drawn: -1, target: -1, pending: null, snapshot: null };
      track.player.on('loaded', function (identity) {
        track.render.snapshot = track.snapshots.find(function (p) {
          return (p.streamSessionId || '') === identity.streamSessionId && (p.snapshotId || 0) === identity.snapshotId;
        });
        // The mirror can restore its own keyframe while the session is paused.
        if (track === model.active && !track.render.pending && track.render.drawn === track.render.target) {
          presentTrack(track);
        }
      });
    });
  }

  function lastAtOrBefore(rows, key, time) {
    var lo = 0;
    var hi = rows.length;
    while (lo < hi) {
      var mid = Math.floor((lo + hi) / 2);
      if (rows[mid][key] <= time) lo = mid + 1;
      else hi = mid;
    }
    return lo - 1;
  }

  function trackForTime(position) {
    if (!model.follow && model.pinned) return model.pinned;
    var available = null;
    var latestAction = -Infinity;
    var ended = null;
    var endedAction = -Infinity;
    var first = model.tracks[0];
    for (const track of model.tracks) {
      if (track.offset < first.offset) first = track;
      if (track.offset > position) continue;
      var action = track.actions[lastAtOrBefore(track.actions, 'at', Math.min(position, track.end))];
      var at = action ? action.at : -Infinity;
      if (track.end <= position) {
        if (!ended || track.end > ended.end || (track.end === ended.end && at > endedAction)) {
          ended = track;
          endedAction = at;
        }
        continue;
      }
      if (!available || at > latestAction) {
        available = track;
        latestAction = at;
      }
    }
    return available || ended || first;
  }

  function showTrack(track) {
    model.tracks.forEach(function (candidate) {
      candidate.container.hidden = candidate !== track;
      if (candidate.chip) candidate.chip.setAttribute('aria-pressed', String(candidate === track && !model.follow));
    });
    model.active = track;
    syncOverlayClasses();
  }

  // FSB's own overlays from the recording, drawn into the track's mirror at
  // its local time.
  function paintOverlays(track, local) {
    if (!overlays || !track.overlays || !track.overlays.frames.length) return;
    var doc = null;
    try {
      var mirror = track.container.querySelector('iframe');
      doc = mirror && mirror.contentDocument;
    } catch (_error) { /* the mirror is gone */ }
    if (!doc) return;
    var at = Number.isFinite(local) ? local : 0;
    overlays.paint(doc, els.showOverlays.checked ? overlays.frameAt(track.overlays, at) : null,
      track.overlays.defs, track.firstT + at);
  }

  // The stage hides the kit's own glow and label while the switch is off, and
  // the full-screen caption card while the recorded pill shows.
  function syncOverlayClasses() {
    var on = els.showOverlays.checked;
    els.stage.classList.toggle('rp-overlays-off', !on);
    els.stage.classList.toggle('rp-fsb-overlays', on && !!model.active && model.active.overlays.frames.length > 0);
  }

  // A track changes its DOM only when the session crosses a recorded event.
  // While a snapshot parses, retain just the most recent target for this mirror.
  async function drawTrack(track, render) {
    try {
      while (track.render === render && model.active === track && render.drawn !== render.target) {
        var target = render.target;
        await track.player.seek(render.local);
        render.drawn = target;
      }
      if (track.render === render && model.active === track) presentTrack(track);
    } finally {
      render.pending = null;
    }
  }

  function presentTrack(track) {
    if (track.render.snapshot) sizeTrack(track, track.render.snapshot);
    track.render.snapshot = null;
    paintOverlays(track, model.position - track.offset);
    if (track.container.style.visibility) track.container.style.visibility = '';
  }

  function displayPosition(position, refreshTabs) {
    model.position = Math.max(0, Math.min(model.duration, position));
    var track = trackForTime(model.position);
    var switching = track !== model.active;
    if (switching || refreshTabs) showTrack(track);
    renderPosition(model.position);
    var render = track.render;
    var target = Math.max(0, lastAtOrBefore(track.events, 't', model.t0 + model.position));
    if ((switching && target !== render.drawn) || (render.pending && target !== render.target)) {
      track.container.style.visibility = 'hidden';
    }
    render.target = target;
    render.local = Math.min(track.end - track.offset,
      Math.max(track.events[target].t - track.firstT, model.position - track.offset));
    if (!render.pending && render.drawn !== target) {
      render.pending = drawTrack(track, render);
    } else if (!render.pending) {
      presentTrack(track);
    }
    return render.pending;
  }

  function seekTo(position) {
    if (clockAnchor !== null) clockAnchor = performance.now();
    return displayPosition(position);
  }

  function settleClock() {
    if (clockAnchor === null) return;
    var now = performance.now();
    var elapsed = now - clockAnchor;
    clockAnchor = now;
    displayPosition(model.position + elapsed * model.speed);
    if (model.position >= model.duration) setPlaying(false);
  }

  function tick() {
    clockFrame = null;
    settleClock();
    if (clockAnchor !== null) clockFrame = requestAnimationFrame(tick);
  }

  function stopClock() {
    if (clockFrame !== null) cancelAnimationFrame(clockFrame);
    clockFrame = null;
    clockAnchor = null;
  }

  function startClock() {
    if (!model.playing || scrubPointer !== null || clockAnchor !== null) return;
    clockAnchor = performance.now();
    clockFrame = requestAnimationFrame(tick);
  }

  // ---------------------------------------------------------------------------
  // UI
  // ---------------------------------------------------------------------------

  function setSlate(text) {
    if (els.slateText.textContent !== text) els.slateText.textContent = text;
    if (els.slate.hidden !== !text) els.slate.hidden = !text;
  }

  function gapTextAt(position) {
    if (!model.active) return '';
    var tail = model.tailGaps;
    var gaps = model.follow && tail.length && position >= tail[0].at ? tail : model.active.gaps;
    var latest = gaps[lastAtOrBefore(gaps, 'at', position)];
    if (!latest || latest.kind !== 'gap') return '';
    var reasonId = GAP_REASONS[latest.data && latest.data.reason] || 'reasonUnknown';
    return say('gap', { reason: say(reasonId) });
  }

  function renderPosition(position) {
    els.scrub.value = String(Math.round(position));
    var time = lib.clock(position) + ' / ' + lib.clock(model.duration);
    if (els.time.textContent !== time) els.time.textContent = time;
    var local = model.active ? position - model.active.offset : 0;
    setSlate(local < 0 ? say('notStarted') : gapTextAt(position));
    var current = model.actions[lastAtOrBefore(model.actions, 'at', position)] || null;
    if (model.captionAction !== current) {
      model.captionAction = current;
      var data = current && current.data ? current.data : {};
      // Announce the recorded label once per action, even as the clock advances.
      els.fsStatus.textContent = els.captionText.textContent = data.label || '';
      els.fsDetail.textContent = els.captionTool.textContent = data.tool || '';
      els.fsCard.hidden = !data.label && !data.tool;
    }
  }

  function buildTabs() {
    if (model.tracks.length < 2) return;
    els.tabs.hidden = false;
    model.tracks.forEach(function (track) {
      var chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'rp-chip';
      chip.setAttribute('aria-pressed', 'false');
      var label = document.createElement('span');
      label.textContent = track.label;
      chip.appendChild(label);
      if (track.origin) {
        var origin = document.createElement('span');
        origin.className = 'rp-chip-origin';
        origin.setAttribute('translate', 'no');
        origin.textContent = track.origin;
        chip.appendChild(origin);
      }
      chip.addEventListener('click', function () {
        model.follow = false;
        els.follow.setAttribute('aria-pressed', 'false');
        model.pinned = track;
        displayPosition(model.position, true);
      });
      track.chip = chip;
      els.tabs.appendChild(chip);
    });
    els.follow.addEventListener('click', function () {
      model.follow = true;
      els.follow.setAttribute('aria-pressed', 'true');
      model.pinned = null;
      displayPosition(model.position, true);
    });
  }

  function buildMarkers() {
    while (els.markers.firstChild) els.markers.removeChild(els.markers.firstChild);
    if (!model.duration) return;
    model.markers.forEach(function (marker) {
      var kind = marker.kind === 'action-start' ? 'action'
        : marker.kind === 'navigation' ? 'navigation'
        : marker.kind === 'gap' ? 'gap' : null;
      if (!kind) return;
      var tick = document.createElement('span');
      tick.className = 'rp-marker ' + kind;
      tick.style.left = ((marker.at / model.duration) * 100).toFixed(3) + '%';
      els.markers.appendChild(tick);
    });
  }

  function labelButton(button, label) {
    button.setAttribute('aria-label', label);
    button.title = label;
  }

  function setPlaying(playing) {
    model.playing = playing;
    if (playing) startClock();
    else stopClock();
    els.playIcon.className = 'fa-solid ' + (playing ? 'fa-pause' : 'fa-play');
    labelButton(els.play, say(playing ? 'pause' : 'play'));
    revealControls();
  }

  function togglePlay() {
    if (!model.active || !model.duration) return;
    if (model.playing) {
      settleClock();
      setPlaying(false);
      return;
    }
    if (model.position === model.duration) seekTo(0);
    setPlaying(true);
  }

  function stepAction(direction) {
    if (!model.actions.length) return;
    var target = null;
    if (direction > 0) {
      target = model.actions.find(function (m) { return m.at - ACTION_LEAD_MS > model.position + 10; });
    } else {
      for (var i = model.actions.length - 1; i >= 0; i--) {
        if (model.actions[i].at - ACTION_LEAD_MS < model.position - 500) { target = model.actions[i]; break; }
      }
    }
    if (target) seekTo(Math.max(0, target.at - ACTION_LEAD_MS));
  }

  function inFullscreen() {
    return document.fullscreenElement === els.player;
  }

  async function toggleFullscreen() {
    if (els.fullscreen.disabled || fullscreenPending) return;
    fullscreenPending = true;
    try {
      if (inFullscreen()) {
        await document.exitFullscreen();
      } else {
        focusBeforeFullscreen = document.activeElement;
        els.player.dataset.theme = 'dark';
        await els.player.requestFullscreen({ navigationUI: 'hide' });
      }
    } catch (_error) {
      if (!inFullscreen()) {
        delete els.player.dataset.theme;
        focusBeforeFullscreen = null;
      }
    } finally {
      fullscreenPending = false;
    }
  }

  function revealControls() {
    clearTimeout(idleTimer);
    els.player.classList.remove('rp-idle');
    if (!inFullscreen() || !model.playing || scrubPointer !== null) return;
    idleTimer = setTimeout(function () {
      var control = ':is(button, input, select)';
      if (els.player.querySelector(control + ':focus-visible')) return;
      if (matchMedia('(hover: hover)').matches && els.player.querySelector(control + ':hover')) return;
      els.player.classList.add('rp-idle');
    }, 2000);
  }

  function onFullscreenChange() {
    var active = inFullscreen();
    els.fullscreenIcon.className = 'fa-solid ' + (active ? 'fa-down-left-and-up-right-to-center' : 'fa-up-right-and-down-left-from-center');
    labelButton(els.fullscreen, say(active ? 'exitFullscreen' : 'fullscreen'));
    [els.header, els.notice, els.footnote, els.rail].forEach(function (el) { el.inert = active; });
    els.rail.hidden = active;
    if (active) {
      els.player.focus({ preventScroll: true });
    } else {
      delete els.player.dataset.theme;
      var target = focusBeforeFullscreen;
      focusBeforeFullscreen = null;
      if (target && !target.isConnected && target.href) {
        var href = target.href;
        // The rail's children are session cards; the link sits inside each.
        target = Array.from(els.sessions.querySelectorAll('a.rp-session-title')).find(function (link) { return link.href === href; });
      }
      if (target === document.body) document.activeElement.blur();
      else (target && target.isConnected ? target : els.fullscreen).focus({ preventScroll: true });
    }
    revealControls();
  }

  function finishScrub(event) {
    if (scrubPointer === null || (event.pointerId != null && event.pointerId !== scrubPointer)) return;
    scrubPointer = null;
    startClock();
    revealControls();
  }

  function enableControls() {
    [els.play, els.prev, els.next, els.scrub, els.speed].forEach(function (el) { el.disabled = false; });
    els.scrub.max = String(Math.max(1, Math.round(model.duration)));
    els.prev.disabled = els.next.disabled = model.actions.length === 0;
    els.fullscreen.disabled = !document.fullscreenEnabled;
    els.fullscreen.addEventListener('click', toggleFullscreen);
    els.fsExit.addEventListener('click', toggleFullscreen);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    ['pointermove', 'pointerdown', 'pointerleave', 'focusin', 'focusout'].forEach(function (name) {
      els.player.addEventListener(name, revealControls);
    });
    els.play.addEventListener('click', togglePlay);
    els.prev.addEventListener('click', function () { stepAction(-1); });
    els.next.addEventListener('click', function () { stepAction(1); });
    els.scrub.addEventListener('pointerdown', function (event) {
      if (!event.isPrimary || event.button !== 0) return;
      settleClock();
      stopClock();
      scrubPointer = event.pointerId;
      revealControls();
    });
    window.addEventListener('pointerup', finishScrub, true);
    window.addEventListener('pointercancel', finishScrub, true);
    window.addEventListener('blur', finishScrub);
    els.scrub.addEventListener('input', function () {
      seekTo(Number(els.scrub.value));
    });
    document.addEventListener('keydown', onKeyDown);
  }

  function onKeyDown(event) {
    if (inFullscreen()) revealControls();
    var tag = event.target && event.target.tagName ? event.target.tagName.toLowerCase() : '';
    if (tag === 'textarea' || event.target.isContentEditable) return;
    if (event.key === 'f' && !event.repeat && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      if (tag === 'input' && event.target !== els.scrub && event.target !== els.loadAssets &&
        event.target !== els.showOverlays) return;
      event.preventDefault();
      toggleFullscreen();
      return;
    }
    if (tag === 'input' || tag === 'select' || tag === 'a') return;
    // Space presses a focused button (a tab chip, a step button) as usual.
    if (tag === 'button' && event.key === ' ') return;
    if (event.key === ' ' || event.key === 'k') {
      event.preventDefault();
      togglePlay();
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      if (event.shiftKey) stepAction(1); else seekTo(model.position + SEEK_STEP_MS);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      if (event.shiftKey) stepAction(-1); else seekTo(model.position - SEEK_STEP_MS);
    } else if (event.key === 'Home') {
      event.preventDefault();
      seekTo(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      seekTo(model.duration);
    }
  }

  function initSpeedPicker() {
    try {
      var saved = localStorage.getItem(SPEED_PREF_KEY);
      if (Array.from(els.speed.options).some(option => option.value === saved)) model.speed = Number(saved);
    } catch (_error) { /* keep the default */ }
    els.speed.value = String(model.speed);
    els.speed.addEventListener('change', function () {
      settleClock();
      model.speed = Number(els.speed.value);
      try { localStorage.setItem(SPEED_PREF_KEY, els.speed.value); } catch (_error) { /* keep this session's speed */ }
    });
  }

  function initOverlaysSwitch() {
    try { els.showOverlays.checked = localStorage.getItem(OVERLAYS_PREF_KEY) !== 'off'; } catch (_error) { /* default on */ }
    syncOverlayClasses();
    els.showOverlays.addEventListener('change', function () {
      try { localStorage.setItem(OVERLAYS_PREF_KEY, els.showOverlays.checked ? 'on' : 'off'); } catch (_error) { /* not persisted */ }
      syncOverlayClasses();
      if (model.active && !model.active.render.pending) presentTrack(model.active);
    });
  }

  function initAssetsSwitch() {
    // The switch is hidden, so images always load: a saved 'off' could never
    // be switched back on.
    els.loadAssets.checked = true;
    try { localStorage.removeItem(ASSETS_PREF_KEY); } catch (_error) { /* nothing saved */ }
    els.loadAssets.addEventListener('change', function () {
      try { localStorage.setItem(ASSETS_PREF_KEY, els.loadAssets.checked ? 'on' : 'off'); } catch (_error) { /* not persisted */ }
      if (!model.tracks.length) return;
      var position = model.position;
      setPlaying(false);
      createPlayers();
      seekTo(position);
    });
  }

  async function start() {
    applyTheme();
    initSpeedPicker();
    try {
      if (window.matchMedia) window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
    } catch (_error) { /* older matchMedia */ }
    window.addEventListener('storage', function (event) { if (event.key === THEME_PREF_KEY) applyTheme(); });
    if (locale && typeof locale.boot === 'function') {
      try {
        await locale.boot();
        locale.apply(document);
      } catch (_error) { /* English fallback */ }
      locale.onChange(function () {
        if (catalog) renderCatalog();
        labelButton(els.play, say(model.playing ? 'pause' : 'play'));
        labelButton(els.fullscreen, say(inFullscreen() ? 'exitFullscreen' : 'fullscreen'));
      });
    }
    initAssetsSwitch();
    initOverlaysSwitch();
    try {
      await load();
    } catch (_error) {
      showEmpty(say('failed'));
    }
  }

  start();
})();
