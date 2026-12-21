'use strict';

// Recording player page and the side panel's Watch entry point: script order
// and CSP safety, catalog keys, gap-reason coverage across host/content/page,
// and the look-only guarantees the page relies on.

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const html = read('extension/ui/recording-player.html');
const pageJs = read('extension/ui/recording-player.js');
const previewJs = read('extension/ui/recording-preview.js');
const libJs = read('extension/ui/recording-player-lib.js');
const lib = require('../extension/ui/recording-player-lib.js');
const overlaysJs = read('extension/ui/recording-player-overlays.js');
const overlays = require('../extension/ui/recording-player-overlays.js');
const css = read('extension/ui/recording-player.css');
const hostJs = read('extension/utils/page-recorder-host.js');
const contentJs = read('extension/content/page-recorder.js');
const sidepanelJs = read('extension/ui/sidepanel.js');
const LOCALES = ['en', 'es', 'de', 'fr', 'pt_BR', 'id', 'vi', 'ru', 'he', 'ar', 'ja', 'ko', 'zh_CN', 'zh_TW'];
const catalogs = Object.fromEntries(LOCALES.map((loc) => [loc, JSON.parse(read('extension/_locales/' + loc + '/messages.json'))]));
const copyKey = (english) => 'copy_' + crypto.createHash('sha256').update(english).digest('hex').slice(0, 10);

function pageHandler(name, context) {
  const start = pageJs.indexOf('function ' + name + '(');
  assert.notEqual(start, -1);
  const source = pageJs.slice(start, pageJs.indexOf('\n  }\n', start) + 4);
  return vm.runInNewContext('(' + source + ')', context);
}

test('loads locale, store, player kit, previews and metadata before the page script', () => {
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
  assert.deepEqual(scripts.map((m) => (m[1].match(/src="([^"]+)"/) || [])[1]), [
    // The adapter tells recording-preview.js whether this page draws its own posters (Safari).
    '../utils/platform-adapter.js',
    '../utils/ui-locale.js',
    '../utils/page-recording-store.js',
    '../dist/ui/recording-player-kit.js',
    '../utils/recording-poster-render.js',
    'recording-preview.js',
    'recording-player-lib.js',
    'recording-player-overlays.js',
    'recording-player.js'
  ]);
  scripts.forEach((m) => assert.equal(m[2].trim(), '', 'MV3 CSP blocks inline scripts'));
  assert.ok(html.indexOf('../shared/fsb-ui-core.css') < html.indexOf('recording-player.css'), 'core tokens load first');
  for (const rel of ['extension/dist/ui/recording-player-kit.js', 'extension/dist/content/page-recorder-capture.js']) {
    assert.ok(fs.existsSync(path.join(root, rel)), rel + ' is committed (CI never builds)');
  }
  assert.match(read('extension/dist/ui/recording-player-kit.js'), /FsbRecordingPlayerKit/);
});

test('static copy is keyed and present in every catalog', () => {
  const keys = new Set();
  for (const m of html.matchAll(/data-i18n="([^"]+)">([^<]*)</g)) {
    keys.add(m[1]);
    assert.equal(catalogs.en[m[1]].message, m[2], m[1] + ' fallback matches English');
  }
  for (const m of html.matchAll(/data-i18n-attr="([^"]+)"/g)) {
    m[1].split(',').forEach((pair) => keys.add(pair.split(':')[1]));
    assert.ok(!m[1].includes(';'), 'attribute pairs are comma-separated');
  }
  assert.ok(keys.size >= 10);
  keys.forEach((key) => LOCALES.forEach((loc) => assert.ok(catalogs[loc][key], loc + ' has ' + key)));
});

test('every page COPY entry uses its sha256 key and exists in all locales', () => {
  const entries = [...pageJs.matchAll(/\['(copy_[0-9a-f]{10})', '((?:[^'\\]|\\.)*)'\]/g)];
  assert.ok(entries.length >= 15, "the COPY table was found");
  entries.forEach(([, key, english]) => {
    assert.equal(key, copyKey(english), english + ' is keyed by its sha256');
    LOCALES.forEach((loc) => assert.ok(catalogs[loc][key], loc + ' has ' + key));
  });
});

test('the page explains every gap reason the recorder can write', () => {
  const emitted = new Set();
  for (const source of [hostJs, contentJs]) {
    for (const m of source.matchAll(/'gap', \{ reason: '([a-z-]+)'/g)) emitted.add(m[1]);
    for (const m of source.matchAll(/goMarkersOnly\('([a-z-]+)'\)/g)) emitted.add(m[1]);
    for (const m of source.matchAll(/reason: verdict\.reason/g)) emitted.add('restricted-page');
  }
  ['restricted-page', 'not-html', 'inject-blocked', 'recording-full', 'backpressure', 'snapshot-too-large']
    .forEach((reason) => emitted.add(reason));
  const mapped = pageJs.match(/var GAP_REASONS = \{([\s\S]*?)\};/)[1];
  emitted.forEach((reason) => assert.ok(mapped.includes("'" + reason + "'"), 'GAP_REASONS covers ' + reason));
});

test('playback is look-only: no messaging, scripting or fetches from the page', () => {
  for (const source of [pageJs, libJs, overlaysJs]) {
    assert.doesNotMatch(source, /sendMessage|executeScript|chrome\.tabs\.|fetch\(|XMLHttpRequest/);
  }
  assert.match(pageJs, /inert: true/);
  // The kit enforces this setting before the first seek populates the frame.
  assert.match(pageJs, /loadAssets: els\.loadAssets\.checked/);
});

test('a recorded page with no background shows on white, as in a browser', () => {
  assert.match(read('extension/ui/recording-player.css'), /\.rp-track iframe \{[^}]*background: white;/);
});

test('the side panel opens the player for the session it lists', () => {
  assert.match(sidepanelJs, /chrome\.runtime\.getURL\('ui\/recording-player\.html\?session=' \+ encodeURIComponent\(sessionId\)\)/);
  assert.match(sidepanelJs, /closest\('\.history-watch-btn'\)/);
  assert.match(sidepanelJs, /fsbPageRecordingIndex/);
});

test('the history list re-renders only when the set of recorded sessions changes', () => {
  const start = sidepanelJs.indexOf('function recordedSessionIds(');
  assert.ok(start !== -1, 'recordedSessionIds is defined');
  const source = sidepanelJs.slice(start, sidepanelJs.indexOf('\n}\n', start) + 2);
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(source, ctx);
  const ids = ctx.recordedSessionIds;
  assert.equal(ids({ b: { durationMs: 1 }, a: { state: 'recording' } }), ids({ a: { state: 'ready' }, b: { durationMs: 9 } }),
    'new values for the same sessions change nothing on screen');
  assert.notEqual(ids({ a: {} }), ids({ a: {}, b: {} }));
  assert.equal(ids(undefined), '');
  assert.match(sidepanelJs, /if \(recordedSessionIds\(change\.oldValue\) === recordedSessionIds\(change\.newValue\)\) return;/);
});

test('Space on a focused button presses that button, not play', () => {
  const start = pageJs.indexOf('function onKeyDown(');
  assert.ok(start !== -1, 'onKeyDown is defined');
  const handler = pageJs.slice(start, pageJs.indexOf('\n  }\n', start));
  // The shortcut's preventDefault would otherwise cancel Space on the tab chips and step buttons.
  assert.match(handler, /if \(tag === 'button' && event\.key === ' '\) return;/);
  assert.ok(handler.indexOf("tag === 'button'") < handler.indexOf('togglePlay()'), 'buttons are let through before the shortcut runs');
});

test('the rail links the newest playable recording for each other session', () => {
  const row = (id, historySessionId, startedAt, status = 'finished', chunkCount = 1) =>
    ({ id, historySessionId, startedAt, status, chunkCount });
  const rows = [
    row('undated', 'a'), row('old', 'a', 1), row('current', 'current', 30), row('empty', 'a', 33, 'finished', 0),
    row('new', 'a', 4), row('orphan', 'deleted', 29), row('unlinked', null, 8, 'recording'),
    row('live', 'pending', 2, 'recording'), row('second', 'b', 15)
  ];
  const history = new Map(['current', 'a', 'b'].map(id => [id, { id }]));
  assert.deepEqual(lib.pickSessions(rows, history, 'current').map(r => r.id), ['second', 'new', 'live']);
  assert.equal(lib.newestPerSession(rows).get('a').id, 'new');
  assert.equal(lib.pickRecordingFor(rows, 'a').id, 'new');
  assert.equal(lib.pickRecordingFor(rows, 'missing'), null);
});

test('fullscreen uses the native exit, recorded snapshot dimensions and scoped overlay styles', () => {
  assert.match(pageJs, /els\.player\.requestFullscreen\(\{ navigationUI: 'hide' \}\)/);
  assert.match(pageJs, /document\.addEventListener\('fullscreenchange', onFullscreenChange\)/);
  let toggles = 0;
  let prevented = 0;
  const handleKey = pageHandler('onKeyDown', { inFullscreen: () => false, toggleFullscreen() { toggles++; } });
  const key = { target: { tagName: 'BUTTON' }, key: 'f', preventDefault() { prevented++; } };
  handleKey(key);
  for (const flag of ['repeat', 'altKey', 'ctrlKey', 'metaKey', 'shiftKey']) handleKey({ ...key, [flag]: true });
  handleKey({ ...key, key: 'Escape' });
  assert.equal(toggles, 1);
  assert.equal(prevented, 1);
  assert.match(pageJs, /track\.player\.on\('loaded'/);
  assert.match(css, /max-width: var\(--rp-page-w\)/);
  const kit = read('extension/dist/ui/recording-player-kit.js');
  for (const overlay of ['ps-overlay-glow', 'ps-overlay-progress']) {
    assert.ok(kit.includes(overlay));
    for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      // Restyling the kit's glow and label stays in full screen. Outside it a
      // rule may only hide them: the recorded FSB overlays replace them, and
      // the Show FSB overlays switch hides both.
      if (match[1].includes(overlay)) {
        assert.ok(match[1].includes(':fullscreen') || match[2].trim() === 'display: none !important;', overlay);
      }
    }
  }
  assert.match(css, /\.rp-track\.rp-has-overlays :is\(\.ps-overlay-glow, \.ps-overlay-progress\),\n\.rp-stage\.rp-overlays-off :is\(\.ps-overlay-glow, \.ps-overlay-progress\) \{ display: none !important; \}/);
  assert.match(css, /\.rp-player:fullscreen \.rp-stage\.rp-fsb-overlays \.rp-fs-card \{ display: none; \}/,
    'the full-screen caption card gives way to the recorded pill');
  assert.match(css, /\.rp-player:fullscreen \.ps-overlay-progress \{ display: none !important; \}/);
  const reduced = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
  for (const selector of ['.rp-session', '.rp-tabs', '.rp-transport', '.rp-fs-top', '.rp-fs-card']) assert.ok(reduced.includes(selector));
  assert.match(reduced, /transition: none/);
});

test('leaving full screen focuses the rebuilt session link, not the full-screen button', () => {
  const focused = [];
  const freshLink = { href: 'chrome-extension://id/ui/recording-player.html#r2', isConnected: true, focus() { focused.push('link'); } };
  // The rail was rebuilt in full screen: the link that had focus is gone,
  // and the rail's children are session cards holding the new links.
  const card = { className: 'rp-session', isConnected: true };
  const plain = () => ({});
  const onFullscreenChange = pageHandler('onFullscreenChange', {
    inFullscreen: () => false,
    labelButton() {},
    say: (key) => key,
    revealControls() {},
    document: { body: {}, activeElement: { blur() {} } },
    focusBeforeFullscreen: { href: freshLink.href, isConnected: false },
    els: {
      fullscreenIcon: {},
      fullscreen: { focus() { focused.push('fullscreen'); } },
      player: { dataset: { theme: 'dark' }, focus() {} },
      header: plain(), notice: plain(), footnote: plain(), rail: plain(),
      sessions: {
        children: [card],
        querySelectorAll: (selector) => (selector === 'a.rp-session-title' ? [freshLink] : [])
      }
    }
  });
  onFullscreenChange();
  assert.deepEqual(focused, ['link']);
});

test('releasing a scrub outside the range resumes playback once for the pointer that started it', () => {
  let resumed = 0;
  let revealed = 0;
  const finish = pageHandler('finishScrub', {
    scrubPointer: 5,
    startClock() { resumed++; },
    revealControls() { revealed++; }
  });
  finish({ pointerId: 3 });
  assert.equal(resumed, 0);
  finish({ pointerId: 5 });
  finish({ pointerId: 5 });
  assert.equal(resumed, 1);
  assert.equal(revealed, 1);
  for (const event of ['pointerup', 'pointercancel']) assert.ok(pageJs.includes("window.addEventListener('" + event + "', finishScrub, true)"));
});

test('the speed picker restores a supported preference and changes the running player immediately', () => {
  const options = Array.from(html.matchAll(/<option value="([\d.]+)"( selected)?>/g), m => ({ value: m[1], selected: !!m[2] }));
  assert.deepEqual(options.map(o => o.value), ['0.5', '1', '2', '4', '8']);
  const defaultSpeed = Number(options.find(o => o.selected).value);
  assert.equal(defaultSpeed, 2);
  const prefs = new Map();
  const localStorage = { getItem: key => prefs.get(key), setItem: (key, value) => prefs.set(key, value) };
  function open(storage = localStorage) {
    const applied = [];
    const model = { speed: defaultSpeed };
    const picker = { options, addEventListener(event, fn) { this[event] = fn; } };
    pageHandler('initSpeedPicker', { model, els: { speed: picker }, localStorage: storage, SPEED_PREF_KEY: 'speed', settleClock() { applied.push(model.speed); } })();
    return { picker, applied, model };
  }
  const { picker, applied, model } = open();
  assert.equal(picker.value, '2');
  picker.value = '0.5';
  picker.change();
  assert.deepEqual(applied, [2], 'settle elapsed time at the previous speed');
  assert.equal(model.speed, 0.5);
  assert.equal(open().picker.value, '0.5');
  prefs.set('speed', '7');
  assert.equal(open().picker.value, '2');
  const disabledStorage = open({});
  assert.equal(disabledStorage.picker.value, '2');
  disabledStorage.picker.value = '8';
  disabledStorage.picker.change();
  assert.equal(disabledStorage.model.speed, 8);
});

test('posters and controls work offline and every new label is translated', () => {
  assert.doesNotMatch(html, /(?:src|href)="https?:/);
  assert.match(pageJs, /fa-solid fa-globe/);
  // Rail cards open the next session already playing (autoplay=1).
  assert.match(pageJs, /link\.href = 'recording-player\.html\?session=' \+ encodeURIComponent\(row\.historySessionId\) \+ '&autoplay=1';/);
  for (const english of ['Full screen', 'Exit full screen', 'Other sessions', 'No other sessions have a recording yet.',
    'Show more', 'Recording', 'Expires $WHEN$', 'Expires soon', 'Autopilot', 'Show FSB overlays']) {
    const key = copyKey(english);
    assert.equal(catalogs.en[key].message, english);
    for (const loc of LOCALES.filter(loc => loc !== 'en')) assert.notEqual(catalogs[loc][key].message, english, loc + ' ' + english);
  }
  for (const loc of LOCALES) {
    const expiry = catalogs[loc][copyKey('Expires $WHEN$')];
    assert.match(expiry.message, /\$WHEN\$/);
    assert.equal(expiry.placeholders.when.content, '$1');
  }
});

test('nearby rows load persisted posters independently and retain decoded images across scrolling', async () => {
  let intersect;
  let finish;
  const observed = new Set();
  const reads = [];
  const generated = [];
  const revoked = [];
  const saved = new Map([['warm', new Blob(['webp'])]]);
  const context = vm.createContext({
    IntersectionObserver: class {
      constructor(callback) { intersect = callback; }
      observe(poster) { observed.add(poster); }
      unobserve(poster) { observed.delete(poster); }
    },
    chrome: { runtime: { async sendMessage({ recordingId }) {
      generated.push(recordingId);
      if (recordingId === 'legacy') {
        await new Promise(resolve => { finish = resolve; });
        saved.set(recordingId, new Blob(['backfilled']));
        return true;
      }
      return false;
    } } },
    URL: { createObjectURL: () => 'blob:poster', revokeObjectURL: value => revoked.push(value) },
    document: { createElement: () => ({ decode: async () => {} }) }
  });
  vm.runInContext(previewJs, context);
  const controller = context.FsbRecordingPreview.create({
    store: { async getPoster(id) { reads.push(id); return saved.get(id); } }
  });
  function card(id) {
    const classes = new Set();
    return { id, classes, poster: { classList: { add: name => classes.add(name), remove: name => classes.delete(name) } }, mirror: {
      setAttribute() {}, replaceChildren(image) { this.image = image; }
    } };
  }
  const settle = () => new Promise(resolve => setImmediate(resolve));
  const show = (c, visible = true) => intersect([{ target: c.poster, isIntersecting: visible }]);
  const legacy = card('legacy'), warm = card('warm'), missing = card('missing');
  [legacy, warm, missing].forEach(controller.observe);
  assert.deepEqual(reads, []);
  show(legacy);
  show(warm);
  show(missing);
  await settle();
  assert.deepEqual(generated, ['legacy', 'missing']);
  assert.equal(warm.classes.has('has-preview'), true, 'a pending render cannot block a cache hit');
  assert.equal(missing.classes.size, 0);
  const image = warm.mirror.image;
  show(warm, false);
  show(warm);
  await settle();
  assert.equal(warm.mirror.image, image);
  assert.equal(reads.filter(id => id === 'warm').length, 1);
  assert.deepEqual(revoked, []);
  controller.unobserve(legacy);
  finish();
  await settle();
  assert.equal(legacy.mirror.image, undefined, 'late backfill does not reattach a removed card');
  const reopened = card('legacy');
  controller.observe(reopened);
  show(reopened);
  await settle();
  assert.ok(reopened.mirror.image);
  assert.deepEqual(generated, ['legacy', 'missing']);
  controller.clear();
  assert.equal(observed.size, 0);
  assert.equal(warm.mirror.image, undefined);
  assert.equal(revoked.length, 2);
});

test('background capture and both thumbnail surfaces share one pending job per recording', async () => {
  // The offscreen listener runs the renderer it shares with Safari pages.
  const source = read('extension/utils/recording-poster-render.js') + '\n' + read('extension/offscreen/recording-poster.js');
  let receive, release;
  const reads = [];
  const frames = [];
  const context = {
    window: {}, chrome: { runtime: { id: 'fsb', onMessage: { addListener(fn) { receive = fn; } } } },
    FsbPageRecordingStore: {
      async getPoster(id) {
        reads.push(id);
        if (id === 'warm') await new Promise(resolve => { release = resolve; });
        if (id === 'unavailable') throw new Error('database closed');
        return id === 'warm' ? new Blob(['image']) : null;
      },
      async readPreviewFrame(id) { frames.push(id); return null; }
    }
  };
  vm.runInNewContext(source, context);
  const request = id => new Promise(resolve => {
    assert.equal(receive({ target: 'recording-poster-offscreen', recordingId: id }, { id: 'fsb' }, resolve), true);
  });
  const jobs = ['warm', 'warm', 'unavailable', 'missing', 'missing'].map(request);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(reads, ['warm']);
  release();
  assert.deepEqual(await Promise.all(jobs), [true, true, false, false, false]);
  assert.deepEqual(reads, ['warm', 'unavailable', 'missing']);
  assert.deepEqual(frames, ['missing'], 'only a cache miss reads a saved snapshot');
  assert.equal(await request('missing'), false, 'a live recording can retry after its next batch');
  assert.deepEqual(frames, ['missing', 'missing']);
});

test('Safari pages draw missing posters themselves and drop a render for a removed card', async () => {
  let intersect;
  let finishLate;
  const renders = [];
  const messages = [];
  const options = [];
  const drawn = { tag: 'canvas' };
  const context = vm.createContext({
    IntersectionObserver: class {
      constructor(callback) { intersect = callback; }
      observe() {}
      unobserve() {}
    },
    FsbPlatform: { caps: { offscreen: false } },
    FsbRecordingPosterRender: { create(opts) {
      options.push(opts);
      return { async render(id) {
        renders.push(id);
        if (id === 'drawn') return { canvas: drawn };
        if (id === 'saved') return { blob: new Blob(['png']) };
        if (id === 'late') return new Promise(resolve => { finishLate = () => resolve({ canvas: { tag: 'late' } }); });
        return null;
      } };
    } },
    chrome: { runtime: { async sendMessage(message) { messages.push(message); return false; } } },
    URL: { createObjectURL: () => 'blob:poster', revokeObjectURL() {} },
    document: { createElement: () => ({ decode: async () => {} }) }
  });
  vm.runInContext(previewJs, context);
  const store = { async getPoster() { return null; } };
  const controller = context.FsbRecordingPreview.create({ store });
  assert.equal(options[0].store, store);
  assert.equal(options[0].hideStage, true, 'a visible page keeps its drawing stage out of view');
  function card(id) {
    const classes = new Set();
    return { id, classes, poster: { classList: { add: name => classes.add(name), remove: name => classes.delete(name) } }, mirror: {
      setAttribute() {}, replaceChildren(node) { this.image = node; }
    } };
  }
  const settle = () => new Promise(resolve => setImmediate(resolve));
  const show = (c, visible = true) => intersect([{ target: c.poster, isIntersecting: visible }]);
  const cards = ['drawn', 'saved', 'late', 'empty'].map(card);
  cards.forEach(controller.observe);
  cards.forEach(c => show(c));
  await settle();
  const [canvasCard, savedCard, late, empty] = cards;
  assert.equal(canvasCard.mirror.image, drawn, 'a canvas Safari will not save is shown as it is');
  assert.equal(canvasCard.classes.has('has-preview'), true);
  assert.equal(savedCard.classes.has('has-preview'), true, 'a saved poster takes the image path');
  assert.equal(savedCard.mirror.image.src, 'blob:poster');
  assert.equal(empty.classes.size, 0, 'a recording with no snapshot yet stays blank');
  show(canvasCard, false);
  show(canvasCard);
  await settle();
  assert.deepEqual(renders.filter(id => id === 'drawn'), ['drawn'], 'a shown canvas is not drawn again');
  controller.unobserve(late);
  finishLate();
  await settle();
  assert.equal(late.mirror.image, undefined, 'a late render does not attach to a removed card');
  assert.equal(late.classes.size, 0);
  controller.unobserve(canvasCard);
  assert.equal(canvasCard.mirror.image, undefined);
  const reopened = card('drawn');
  controller.observe(reopened);
  show(reopened);
  await settle();
  assert.equal(reopened.mirror.image, drawn);
  assert.deepEqual(messages, [], 'Safari never asks the worker, which has no offscreen document');
});

test('the shared renderer saves a readable poster and shows a tainted one from a kept canvas', async () => {
  const source = read('extension/utils/recording-poster-render.js');
  function harness({ tainted }) {
    const frames = [];
    const saved = [];
    const canvases = [];
    const stages = [];
    const iframe = {
      contentDocument: { documentElement: {}, getAnimations: () => [] },
      contentWindow: { innerWidth: 1280, innerHeight: 720, scrollX: 0, scrollY: 0, scrollTo() {} }
    };
    const context = vm.createContext({
      setTimeout, clearTimeout, Blob,
      chrome: { runtime: { getURL: rel => 'ext://' + rel } },
      Image: class { async decode() {} },
      XMLSerializer: class { serializeToString() { return '<html></html>'; } },
      FsbRecordingPlayerKit: { createPlayer: () => ({ async seek() {}, destroy() {} }) },
      document: {
        body: { append(node) { stages.push(node); } },
        createElement(tag) {
          if (tag !== 'canvas') return { tag, style: {}, setAttribute() {}, remove() {}, querySelector: () => iframe };
          const canvas = {
            width: 0, height: 0, sources: [],
            getContext: () => ({ fillRect() {}, drawImage(src) { canvas.sources.push(src); } }),
            toBlob(done, type) {
              if (tainted) throw Object.assign(new Error('The operation is insecure.'), { name: 'SecurityError' });
              done(new Blob(['poster'], { type }));
            }
          };
          canvases.push(canvas);
          return canvas;
        }
      }
    });
    vm.runInContext(source, context);
    const store = {
      async getPoster(id) { return saved.find(entry => entry.id === id)?.blob || null; },
      async readPreviewFrame(id) { frames.push(id); return { event: { payload: {} } }; },
      async savePoster(id, blob) { saved.push({ id, blob }); return true; }
    };
    return { renderer: context.FsbRecordingPosterRender.create({ store, hideStage: true }), frames, saved, canvases, stages };
  }

  const readable = harness({ tainted: false });
  const first = await readable.renderer.render('r1');
  assert.ok(first.blob, 'a readable canvas comes back as a stored poster');
  assert.equal(readable.saved.length, 1);
  assert.equal(readable.stages[0].style.visibility, 'hidden', 'the stage stays out of view in a page');
  assert.equal(readable.stages[0].inert, true);
  assert.equal(await readable.renderer.prepare('r1'), true, 'the offscreen contract still reports a stored poster');
  assert.deepEqual(readable.frames, ['r1'], 'a stored poster is never drawn twice');

  const tainted = harness({ tainted: true });
  const shown = await tainted.renderer.render('r1');
  assert.ok(shown.canvas, 'a tainted canvas is shown instead');
  assert.deepEqual(tainted.saved, [], 'nothing is stored when Safari refuses to read the canvas back');
  const again = await tainted.renderer.render('r1');
  assert.notEqual(again.canvas, shown.canvas, 'each card gets its own copy');
  assert.equal(again.canvas.sources[0], shown.canvas.sources[0], 'both copy the kept drawing');
  assert.deepEqual(tainted.frames, ['r1'], 'a kept canvas is not drawn again');
  assert.equal(await tainted.renderer.prepare('r2'), false, 'the offscreen contract reports nothing stored');
  for (let i = 0; i < 40; i++) await tainted.renderer.render('fill' + i);
  await tainted.renderer.render('r1');
  assert.equal(tainted.frames.filter(id => id === 'r1').length, 2, 'the oldest kept canvas is let go');
});

test('replay starts only when autoplay=1 and the initial frame is ready', async () => {
  const startRoute = pageJs.indexOf('  var route = ');
  const route = pageJs.slice(startRoute, pageJs.indexOf('\n\n', startRoute));
  const startLoad = pageJs.indexOf('  async function load()');
  const load = pageJs.slice(startLoad, pageJs.indexOf('\n  }\n', startLoad) + 4);
  for (const [query, duration, plays] of [
    ['', 1000, false], ['&autoplay=0', 1000, false], ['&autoplay=true', 1000, false],
    ['&autoplay=1', 0, false], ['&autoplay=1', 1000, true]
  ]) {
    const order = [];
    let ready;
    const recording = { id: 'r1', historySessionId: 's1', status: 'finished', tracks: { t1: {} }, chunkCount: 1 };
    const context = vm.createContext({
      URLSearchParams,
      location: { search: '?session=s1' + query },
      kit: { STREAM: { SNAPSHOT: 'snapshot' } },
      store: {
        async readMarkers() { return []; },
        async readTrackEvents() { return [{ t: 10, type: 'snapshot', payload: { html: '<p>Frame</p>' } }, { t: 10 + duration }]; }
      },
      lib,
      overlays: null,
      watchCatalog() {},
      async refreshCatalog() { return [recording]; },
      model: {},
      els: { empty: { hidden: false } },
      say() {},
      buildMarkers() {},
      createPlayers() { order.push('players'); },
      seekTo(at) {
        assert.equal(at, 0);
        order.push('seek');
        return new Promise(resolve => { ready = resolve; });
      },
      togglePlay() { order.push('play'); },
      buildTabs() {},
      enableControls() { order.push('controls'); }
    });
    vm.runInContext(route + '\n' + load, context);
    const loading = context.load();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(order, ['players', 'seek']);
    assert.equal(context.els.empty.hidden, false);
    ready();
    await loading;
    assert.deepEqual(order, plays ? ['players', 'seek', 'play', 'controls'] : ['players', 'seek', 'controls']);
    assert.equal(context.els.empty.hidden, true);
  }
});

test('MCP expiry follows the earlier recording or history cutoff, including older ISO timestamps', () => {
  const hour = 3600000;
  const day = 24 * hour;
  const row = { driver: 'mcp', status: 'finished', endedAt: 10 * day };
  assert.deepEqual([undefined, 'bad', -7, '28', 999].map(lib.clampRetentionDays), [30, 30, 1, 28, 365]);
  assert.equal(lib.expiresAt(row, { endTime: 12 * day, startTime: day }, 3), 13 * day);
  assert.equal(lib.expiresAt(row, { startTime: new Date(8 * day).toISOString() }, 3), 11 * day);
  assert.equal(lib.expiresAt(row, {}, 3), 13 * day);
  assert.equal(lib.expiresAt({ ...row, driver: 'autopilot' }, {}, 3), null);
  assert.equal(lib.expiresAt({ ...row, status: 'recording' }, {}, 3), null);
  assert.equal(lib.expiryParts(null, day), null);
  assert.deepEqual(lib.expiryParts(0, day), { soon: true });
  assert.deepEqual(lib.expiryParts(day + hour - 1, day), { soon: true });
  assert.deepEqual(lib.expiryParts(day + 4 * hour, day), { value: 4, unit: 'hour' });
  assert.deepEqual(lib.expiryParts(29 * day, day), { value: 28, unit: 'day' });
});

test('formats recording metadata and caps snapshots to their recorded viewport', () => {
  assert.deepEqual([0, -1, 59999, 61000, 3661000].map(lib.clock), ['0:00', '0:00', '0:59', '1:01', '1:01:01']);
  assert.equal(lib.formatSize(62000000, 'en'), '62 MB');
  assert.equal(lib.formatSize(3500, 'de'), new Intl.NumberFormat('de', { style: 'unit', unit: 'kilobyte' }).format(3.5));
  const nav = url => ({ kind: 'navigation', data: { url } });
  assert.equal(lib.siteOf([nav('https://old.example'), nav('https://x.com/path?q=value'), { kind: 'gap' }]), 'x.com');
  assert.equal(lib.siteOf([nav('not a URL')]), '');
  assert.equal(lib.siteOf([]), '');
  const row = { startedAt: 1000, endedAt: 72000, tracks: { first: { endedAt: 6000 }, last: { endedAt: 12000 } } };
  assert.equal(lib.recordingDuration(row), 11000);
  assert.equal(lib.recordingDuration({ ...row, tracks: {} }), 71000);
  assert.deepEqual(lib.snapshotSize({ viewportWidth: 640, pageWidth: 1900, viewportHeight: 480 }), { width: 640, height: 480 });
  assert.deepEqual(lib.snapshotSize({ pageWidth: 900, pageHeight: 6000 }), { width: 900, height: 1080 });
  assert.deepEqual(lib.snapshotSize({ viewportWidth: -1 }), { width: 1920, height: 1080 });
});

// ---------------------------------------------------------------------------
// FSB's recorded overlays (recording-player-overlays.js)
// ---------------------------------------------------------------------------

// A small DOM for the mirror: elements, text, shadow roots, and a template
// that parses the markup the recorder writes (escaped text, double-quoted
// attributes, void elements without end tags).
const VOID_ELEMENTS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const decodeEntities = (text) => text.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');

class FakeNode {
  constructor(doc) { this.ownerDocument = doc; this.parentNode = null; this.childNodes = []; }
  get nextSibling() {
    const siblings = this.parentNode ? this.parentNode.childNodes : [];
    return siblings[siblings.indexOf(this) + 1] || null;
  }
  appendChild(node) { return this.insertBefore(node, null); }
  insertBefore(node, ref) {
    if (node.parentNode) node.parentNode.removeChild(node);
    const index = ref ? this.childNodes.indexOf(ref) : -1;
    this.childNodes.splice(index < 0 ? this.childNodes.length : index, 0, node);
    node.parentNode = this;
    this.ownerDocument.inserted.push(node);
    return node;
  }
  removeChild(node) {
    this.childNodes.splice(this.childNodes.indexOf(node), 1);
    node.parentNode = null;
    return node;
  }
  replaceChild(node, old) { this.insertBefore(node, old); return this.removeChild(old); }
  get textContent() { return this.childNodes.map((child) => child.textContent).join(''); }
  set textContent(value) {
    this.childNodes.slice().forEach((child) => this.removeChild(child));
    if (value) this.appendChild(new FakeText(this.ownerDocument, String(value)));
  }
}

class FakeText extends FakeNode {
  constructor(doc, data) { super(doc); this.nodeType = 3; this.data = data; }
  get textContent() { return this.data; }
}

class FakeElement extends FakeNode {
  constructor(doc, name) {
    super(doc);
    this.nodeType = 1;
    this.localName = name;
    this.namespaceURI = 'http://www.w3.org/1999/xhtml';
    this.attrs = new Map();
    this.shadowRoot = null;
  }
  get attributes() { return [...this.attrs].map(([name, value]) => ({ name, value, namespaceURI: null })); }
  getAttribute(name) { return this.attrs.has(name) ? this.attrs.get(name) : null; }
  setAttribute(name, value) { this.attrs.set(name, String(value)); }
  setAttributeNS(_ns, name, value) { this.attrs.set(name, String(value)); }
  removeAttribute(name) { this.attrs.delete(name); }
  hasAttribute(name) { return this.attrs.has(name); }
  attachShadow({ mode }) {
    assert.equal(mode, 'open');
    this.shadowRoot = new FakeNode(this.ownerDocument);
    this.shadowRoot.nodeType = 11;
    return this.shadowRoot;
  }
  set innerHTML(markup) {
    this.content = new FakeNode(this.ownerDocument);
    const stack = [this.content];
    for (const m of markup.matchAll(/<\/[A-Za-z][\w:-]*\s*>|<([A-Za-z][\w:-]*)((?:\s+[^\s=>"]+(?:="[^"]*")?)*)\s*>|([^<]+)/g)) {
      const top = stack[stack.length - 1];
      if (m[3] !== undefined) {
        top.appendChild(new FakeText(this.ownerDocument, decodeEntities(m[3])));
      } else if (m[1]) {
        const node = new FakeElement(this.ownerDocument, m[1]);
        for (const a of m[2].matchAll(/([^\s=>"]+)(?:="([^"]*)")?/g)) node.setAttribute(a[1], decodeEntities(a[2] || ''));
        top.appendChild(node);
        if (!VOID_ELEMENTS.has(m[1].toLowerCase())) stack.push(node);
      } else {
        stack.pop();
      }
    }
  }
}

function fakeMirror() {
  const doc = { inserted: [] };
  doc.createElement = (name) => new FakeElement(doc, name);
  doc.documentElement = new FakeElement(doc, 'html');
  doc.documentElement.appendChild(new FakeElement(doc, 'head'));
  doc.documentElement.appendChild(new FakeElement(doc, 'body'));
  doc.inserted.length = 0;
  return doc;
}

const replayHosts = (doc) => doc.documentElement.childNodes.filter((node) => node.hasAttribute('data-fsb-replay-overlay'));

test('a track\'s scenes become frames on its clock, with every string any scene sent', () => {
  const events = [
    { t: 1000, type: 'ext:dom-snapshot', payload: {} },
    // The capture kit's own overlay events carry no scene.
    { t: 1200, type: 'ext:dom-overlay', payload: { glow: null, progress: null } },
    { t: 1500, type: 'ext:dom-overlay', payload: { glow: null, progress: null, fsb: { v: 1, defs: { 7: 'style', 8: 'markup' }, layers: [
      { key: 2, z: 4, host: 7, css: 7, html: 8, clock: 900 },
      { key: 3, z: 1, host: 7, css: 7, html: 8 },
      { key: 'scrubbed', z: 1, host: 7, css: 7, html: 8 }
    ] } } },
    { t: 2500, type: 'ext:dom-overlay', payload: { fsb: { v: 1, defs: {}, layers: [] } } },
    { t: 3000, type: 'ext:dom-overlay', payload: { fsb: { v: 2, defs: { 9: 'a later format' }, layers: [] } } }
  ];
  const line = overlays.timeline(events, 'ext:dom-overlay', 1000);
  assert.deepEqual([...line.defs], [[7, 'style'], [8, 'markup']]);
  assert.deepEqual(line.frames.map((frame) => frame.at), [500, 1500]);
  assert.deepEqual(line.frames[0].layers.map((layer) => layer.key), [3, 2], 'stacked by rank; a layer with a non-number field is dropped');
  assert.equal(overlays.frameAt(line, 499), null);
  assert.equal(overlays.frameAt(line, 500), line.frames[0]);
  assert.equal(overlays.frameAt(line, 1499), line.frames[0]);
  assert.equal(overlays.frameAt(line, 60000), line.frames[1]);
  assert.equal(overlays.frameAt({ frames: [] }, 10), null);
  assert.deepEqual([0, 999, 1000, 59999, 75000, 3600000, -5].map(overlays.elapsedText),
    ['0:00', '0:00', '0:01', '0:59', '1:15', '60:00', '0:00']);
  // The pill's timer counts the same way.
  const pill = read('extension/content/visual-feedback.js');
  assert.match(pill, /_formatElapsed\(ms\) \{\n\s+var totalSeconds = Math\.floor\(ms \/ 1000\);\n\s+var minutes = Math\.floor\(totalSeconds \/ 60\);\n\s+var seconds = totalSeconds % 60;\n\s+return minutes \+ ':' \+ \(seconds < 10 \? '0' : ''\) \+ seconds;/);
});

test('paints recorded overlays after <body> and changes them in place', () => {
  const doc = fakeMirror();
  const pillMarkup = (outClass, out, inClass, status) =>
    '<div class="pl-host thinking"><span class="pl-out ' + outClass + '">' + out + '</span><span class="pl-in ' + inClass + '">' + status +
    '</span><span class="pl-time" data-fsb-replay-clock=""></span></div>';
  const defs = new Map([
    [1, 'all:initial!important;position:fixed!important'],
    [2, '.pl-in.a { animation: plInA 0.42s; } .pl-in.b { animation: plInB 0.42s; }'],
    [3, pillMarkup('a', '', 'a', 'Clicking &quot;…&quot;')],
    [4, pillMarkup('b', 'Clicking &quot;…&quot;', 'b', 'Typing &quot;…&quot;')],
    [5, '.box-overlay { border: 2.5px solid rgba(255, 140, 0, 0.8); }'],
    [6, '<div class="glow-root"><div class="box-overlay" style="left: 10px; top: 20px"></div></div>']
  ]);
  const pillLayer = (html) => ({ key: 9, z: 4, host: 1, css: 2, html, clock: 1000 });
  const first = { at: 0, layers: [pillLayer(3)] };
  overlays.paint(doc, first, defs, 6000);
  const [host] = replayHosts(doc);
  assert.equal(doc.documentElement.childNodes.indexOf(host), 2, 'after <body>, where FSB puts its hosts');
  assert.equal(host.getAttribute('style'), defs.get(1));
  const shadow = host.shadowRoot;
  assert.equal(shadow.childNodes[0].localName, 'style');
  assert.equal(shadow.childNodes[0].textContent, defs.get(2));
  const pill = shadow.childNodes[1];
  const line = pill.childNodes[1];
  assert.equal(line.textContent, 'Clicking "…"');
  assert.equal(pill.childNodes[2].textContent, '0:05', 'the timer counts from its recorded start');

  // The next status flips the a/b classes on the same elements, which
  // restarts their CSS animations as it did on the page.
  overlays.paint(doc, { at: 10, layers: [pillLayer(4)] }, defs, 7500);
  assert.equal(shadow.childNodes[1], pill, 'the pill element stays');
  assert.equal(pill.childNodes[1], line, 'and so does its status line');
  assert.equal(line.getAttribute('class'), 'pl-in b');
  assert.equal(line.textContent, 'Typing "…"');
  assert.equal(pill.childNodes[0].textContent, 'Clicking "…"');
  assert.equal(pill.childNodes[2].textContent, '0:06');

  // A lower layer goes in before the pill without moving the pill's host.
  const glow = { key: 4, z: 2, host: 1, css: 5, html: 6 };
  const frame = { at: 20, layers: [glow, pillLayer(4)] };
  doc.inserted.length = 0;
  overlays.paint(doc, frame, defs, 8000);
  const hosts = replayHosts(doc);
  assert.equal(hosts.length, 2);
  assert.equal(hosts[1], host, 'the pill stays on top');
  assert.ok(!doc.inserted.includes(host), 'and is never moved, which would restart its animations');
  assert.equal(hosts[0].shadowRoot.childNodes[1].childNodes[0].getAttribute('style'), 'left: 10px; top: 20px');

  // The same frame again only moves the clock.
  doc.inserted.length = 0;
  overlays.paint(doc, frame, defs, 9000);
  assert.deepEqual(doc.inserted.filter((node) => node.nodeType === 1), []);
  assert.equal(pill.childNodes[2].textContent, '0:08');

  overlays.paint(doc, { at: 30, layers: [pillLayer(4)] }, defs, 9000);
  assert.deepEqual(replayHosts(doc), [host], 'a layer that leaves the scene leaves the mirror');
  overlays.paint(doc, null, defs, 9000);
  assert.deepEqual(replayHosts(doc), [], 'no frame, no overlays');
  overlays.paint(doc, { at: 40, layers: [{ key: 5, z: 1, host: 1, css: 2, html: 99 }] }, defs, 9000);
  assert.deepEqual(replayHosts(doc), [], 'a layer whose strings never arrived is skipped');
});

test('recorded overlays draw nothing that could run, load or submit', () => {
  assert.equal(overlays.safeCss('.a { color: #f60; }'), '.a { color: #f60; }');
  for (const css of ['.a { background: url(x.png) }', '.a { background: URL(x.png) }', '@import "x.css";',
    '.a { background: image-set("x.png" 1x) }', '.a { background: \\75 rl(x.png) }', 42]) {
    assert.equal(overlays.safeCss(css), '', String(css));
  }
  assert.equal(overlays.keepAttribute('href', '#bead'), true);
  assert.equal(overlays.keepAttribute('src', 'data:image/png;base64,AA'), true);
  for (const [name, value] of [['onload', 'x()'], ['onClick', 'x()'], ['src', 'https://t.example/p.gif'],
    ['href', 'javascript:x()'], ['xlink:href', 'https://t.example/s.svg#a'], ['srcset', 'a.png 1x'], ['formaction', '/x'],
    ['style', 'background:url(https://t.example/b.png)']]) {
    assert.equal(overlays.keepAttribute(name, value), false, name + '=' + value);
  }
  const doc = fakeMirror();
  const defs = new Map([
    [1, 'position:fixed;background:url(https://t.example/b.png)'],
    [2, '@import url(https://t.example/x.css); div { color: red }'],
    [3, '<div onclick="x()" style="color: red"><script>x()</script><img src="https://t.example/p.gif"><img src="data:image/png;base64,AA">' +
      '<iframe srcdoc="x"></iframe><form action="/x"><button>Go</button></form><svg><use href="#g"></use></svg>ok</div>']
  ]);
  overlays.paint(doc, { at: 0, layers: [{ key: 1, z: 1, host: 1, css: 2, html: 3 }] }, defs, 0);
  const [host] = replayHosts(doc);
  assert.equal(host.hasAttribute('style'), false, 'a host style that loads is dropped');
  assert.equal(host.shadowRoot.childNodes[0].textContent, '', 'so is CSS that imports or loads');
  const root = host.shadowRoot.childNodes[1];
  assert.equal(root.hasAttribute('onclick'), false);
  assert.equal(root.getAttribute('style'), 'color: red');
  assert.deepEqual(root.childNodes.map((node) => node.localName || node.data), ['img', 'img', 'svg', 'ok']);
  assert.equal(root.childNodes[0].hasAttribute('src'), false, 'a remote image is never fetched');
  assert.equal(root.childNodes[1].getAttribute('src'), 'data:image/png;base64,AA');
  assert.equal(root.childNodes[2].childNodes[0].getAttribute('href'), '#g');
});

test('the page draws its recorded overlays, and the switch shows or hides them and is remembered', () => {
  assert.match(html, /<label class="rp-switch" hidden>\s*<input type="checkbox" id="rpLoadAssets" checked>/);
  assert.match(html, /<input type="checkbox" id="rpShowOverlays" checked>[\s\S]*?data-i18n="copy_2fa3c9cc3b">Show FSB overlays</);
  assert.match(pageJs, /overlays\.timeline\(events, kit\.STREAM\.OVERLAY, events\[0\]\.t\)/);
  // The session clock owns the overlays, including gaps beyond the final frame.
  assert.match(pageJs, /paintOverlays\(track, model\.position - track\.offset\)/);
  assert.match(pageJs, /event\.target !== els\.showOverlays\) return;/, 'f toggles full screen from the switch too');

  const prefs = new Map();
  const localStorage = {
    getItem: (key) => prefs.get(key),
    setItem: (key, value) => prefs.set(key, value),
    removeItem: (key) => prefs.delete(key)
  };
  const classList = () => ({ names: new Set(), toggle(name, on) { if (on) this.names.add(name); else this.names.delete(name); } });
  function open() {
    const painted = [];
    const active = { overlays: { frames: [{}] }, render: {}, offset: 100, container: { style: {} } };
    const ctx = {
      localStorage,
      OVERLAYS_PREF_KEY: 'overlays',
      model: { active, position: 1334 },
      els: { stage: { classList: classList() }, showOverlays: { checked: true, addEventListener(event, fn) { this[event] = fn; } } },
      paintOverlays: (track, local) => painted.push([track, local])
    };
    ctx.presentTrack = pageHandler('presentTrack', ctx);
    ctx.syncOverlayClasses = pageHandler('syncOverlayClasses', ctx);
    pageHandler('initOverlaysSwitch', ctx)();
    return { ctx, painted, active, stage: ctx.els.stage.classList.names, toggle: ctx.els.showOverlays };
  }
  const first = open();
  assert.equal(first.toggle.checked, true, 'on by default');
  assert.deepEqual([...first.stage], ['rp-fsb-overlays'], 'the recorded pill replaces the full-screen caption card');
  first.toggle.checked = false;
  first.toggle.change();
  assert.equal(prefs.get('overlays'), 'off');
  assert.deepEqual([...first.stage], ['rp-overlays-off']);
  assert.deepEqual(first.painted, [[first.active, 1234]], 'the mirror updates at once');
  const second = open();
  assert.equal(second.toggle.checked, false, 'the choice is remembered');
  second.toggle.checked = true;
  second.toggle.change();
  assert.equal(prefs.get('overlays'), 'on');

  // Page images: the switch is hidden, so a saved 'off' would be stuck.
  prefs.set('assets', 'off');
  const loadAssets = { checked: false, addEventListener() {} };
  pageHandler('initAssetsSwitch', { localStorage, ASSETS_PREF_KEY: 'assets', els: { loadAssets } })();
  assert.equal(loadAssets.checked, true);
  assert.equal(prefs.has('assets'), false);
});

test('the session clock drives tab handoffs, pending scrubs, quiet periods and marker-only endings', async () => {
  let now = 0;
  let scheduled = null;
  function element() {
    return {
      style: {}, classList: { toggle() {}, remove() {} },
      options: [{ value: '1' }, { value: '2' }], children: [],
      setAttribute(key, value) { this[key] = value; },
      addEventListener(key, handler) { this[key] = handler; },
      appendChild(child) { this.children.push(child); }
    };
  }
  const context = {
    URLSearchParams, location: { search: '' }, document: { getElementById: element, createElement: element },
    FsbRecordingPlayerLib: lib, FsbRecordingPreview: { create() {} },
    performance: { now: () => now }, localStorage: { getItem: () => '1', setItem() {} },
    requestAnimationFrame(callback) { assert.equal(scheduled, null); scheduled = callback; return 1; },
    cancelAnimationFrame() { scheduled = null; }, clearTimeout() {}
  };
  const api = vm.runInNewContext(pageJs.replace('  start();', '  return { model, els, seekTo, togglePlay, buildTabs, initSpeedPicker };'), context);
  const { model, els } = api;
  let release;
  const makeTrack = (trackId, times) => ({
    trackId, firstT: times[0], offset: times[0], end: times.at(-1), actions: [], gaps: [],
    container: element(), overlays: { frames: [] }, events: times.map(t => ({ t })),
    seeks: [], render: { drawn: -1, target: -1, pending: null },
    player: { seek(t) {
      const track = model.active;
      track.seeks.push(t);
      if (trackId === 'B' && track.seeks.length === 1) return new Promise(resolve => { release = resolve; });
      return Promise.resolve();
    } }
  });
  const a = makeTrack('A', [0, 1000]);
  const b = makeTrack('B', [0, 1500, 2000, 3000, 4000]);
  a.actions = [{ trackId: 'A', at: 100, data: { label: 'Read A' } }];
  b.gaps = [{ kind: 'gap', at: 9000, data: { reason: 'recording-full' } }];
  Object.assign(model, { t0: 0, duration: 20000, tracks: [a, b], tailGaps: b.gaps, actions: [...a.actions, { at: 12000, data: { label: 'Finished' } }] });
  function advance(ms) {
    now += ms;
    const frame = scheduled;
    scheduled = null;
    if (frame) frame();
  }
  api.initSpeedPicker();
  api.buildTabs();
  await api.seekTo(0);
  api.togglePlay();
  advance(1000);
  assert.equal(model.active, b, 'the last action on the ended tab cannot take focus back');
  els.speed.value = '2';
  els.speed.change();
  advance(300);
  api.togglePlay();
  els.speed.value = '1';
  els.speed.change();
  advance(1000);
  assert.equal(model.position, 1600, 'pausing a pending handoff freezes the session');
  a.chip.click();
  await api.seekTo(1800);
  assert.equal(model.active, a, 'a manually pinned tab holds its final frame');
  els.follow.click();
  api.seekTo(2100);
  const latest = api.seekTo(3300);
  assert.deepEqual(b.seeks, [1000], 'only the first seek is in flight');
  release();
  await latest;
  assert.deepEqual(b.seeks, [1000, 3300], 'only the latest requested state is drawn');
  assert.equal(model.position, 3300);
  await api.seekTo(500);
  assert.equal(model.active, a);
  api.togglePlay();
  advance(10000);
  assert.equal(model.position, 10500, 'ten quiet seconds at 1× are ten recorded seconds');
  assert.equal(model.active, b);
  assert.match(els.slateText.textContent, /size limit/);
  now += 500;
  els.speed.value = '2';
  els.speed.change();
  advance(500);
  assert.equal(model.position, 12000);
  assert.equal(els.captionText.textContent, 'Finished');
  advance(5000);
  assert.equal(model.position, 20000);
  assert.equal(els.time.textContent, '0:20 / 0:20');
  assert.equal(model.playing, false);
  assert.equal(scheduled, null);
  api.togglePlay();
  assert.equal(model.position, 0);
  advance(100);
  assert.equal(model.position, 200);
});
