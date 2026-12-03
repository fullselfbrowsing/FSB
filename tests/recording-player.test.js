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
const libJs = read('extension/ui/recording-player-lib.js');
const lib = require('../extension/ui/recording-player-lib.js');
const css = read('extension/ui/recording-player.css');
const hostJs = read('extension/utils/page-recorder-host.js');
const contentJs = read('extension/content/page-recorder.js');
const sidepanelJs = read('extension/ui/sidepanel.js');
const LOCALES = ['en', 'de', 'es', 'ja', 'ko', 'ru', 'zh_CN', 'zh_TW'];
const catalogs = Object.fromEntries(LOCALES.map((loc) => [loc, JSON.parse(read('extension/_locales/' + loc + '/messages.json'))]));
const copyKey = (english) => 'copy_' + crypto.createHash('sha256').update(english).digest('hex').slice(0, 10);

function pageHandler(name, context) {
  const start = pageJs.indexOf('function ' + name + '(');
  assert.notEqual(start, -1);
  const source = pageJs.slice(start, pageJs.indexOf('\n  }\n', start) + 4);
  return vm.runInNewContext('(' + source + ')', context);
}

test('loads locale, store, player kit and metadata helpers before the page script', () => {
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
  assert.deepEqual(scripts.map((m) => (m[1].match(/src="([^"]+)"/) || [])[1]), [
    '../utils/ui-locale.js',
    '../utils/page-recording-store.js',
    '../dist/ui/recording-player-kit.js',
    'recording-player-lib.js',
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
  for (const source of [pageJs, libJs]) {
    assert.doesNotMatch(source, /sendMessage|executeScript|chrome\.tabs\.|fetch\(|XMLHttpRequest/);
  }
  assert.match(pageJs, /inert: true/);
  // The kit enforces this setting before the first seek populates the frame.
  assert.match(pageJs, /loadAssets: els\.loadAssets\.checked/);
});

test('the side panel opens the player for the session it lists', () => {
  assert.match(sidepanelJs, /chrome\.runtime\.getURL\('ui\/recording-player\.html\?session=' \+ encodeURIComponent\(sessionId\)\)/);
  assert.match(sidepanelJs, /closest\('\.history-watch-btn'\)/);
  assert.match(sidepanelJs, /fsbPageRecordingIndex/);
});

test('picking a tab pauses the tab that was playing', () => {
  const start = pageJs.indexOf("chip.addEventListener('click'");
  const handler = pageJs.slice(start, pageJs.indexOf('track.chip = chip;', start));
  // seekTo pauses only a track it replaces; the handler has already swapped model.active.
  assert.match(handler, /if \(model\.active && model\.active !== track\) model\.active\.player\.pause\(\);\s*model\.active = track;/);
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
    for (const match of css.matchAll(/([^{}]+)\{[^{}]*\}/g)) {
      if (match[1].includes(overlay)) assert.ok(match[1].includes(':fullscreen'), overlay);
    }
  }
  assert.match(css, /\.rp-player:fullscreen \.ps-overlay-progress \{ display: none !important; \}/);
  const reduced = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
  for (const selector of ['.rp-session', '.rp-tabs', '.rp-transport', '.rp-fs-top', '.rp-fs-card']) assert.ok(reduced.includes(selector));
  assert.match(reduced, /transition: none/);
});

test('releasing a scrub outside the range resumes playback once for the pointer that started it', () => {
  let resumed = 0;
  let revealed = 0;
  const finish = pageHandler('finishScrub', {
    scrubPointer: 5,
    model: { playing: true, speed: 2, active: { player: { play({ speed }) { assert.equal(speed, 2); resumed++; } } } },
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
    const model = { speed: defaultSpeed, active: { player: { setSpeed: speed => applied.push(speed) } } };
    const picker = { options, addEventListener(event, fn) { this[event] = fn; } };
    pageHandler('initSpeedPicker', { model, els: { speed: picker }, localStorage: storage, SPEED_PREF_KEY: 'speed' })();
    return { picker, applied };
  }
  const { picker, applied } = open();
  assert.equal(picker.value, '2');
  picker.value = '0.5';
  picker.change();
  assert.deepEqual(applied, [0.5]);
  assert.equal(open().picker.value, '0.5');
  prefs.set('speed', '7');
  assert.equal(open().picker.value, '2');
  const disabledStorage = open({});
  assert.equal(disabledStorage.picker.value, '2');
  disabledStorage.picker.value = '8';
  disabledStorage.picker.change();
  assert.deepEqual(disabledStorage.applied, [8]);
});

test('posters and controls work offline and every new label is translated', () => {
  assert.doesNotMatch(html, /(?:src|href)="https?:/);
  assert.match(pageJs, /fa-solid fa-globe/);
  assert.match(pageJs, /link\.href = 'recording-player\.html\?session=' \+ encodeURIComponent\(row\.historySessionId\)/);
  for (const english of ['Full screen', 'Exit full screen', 'Other sessions', 'No other sessions have a recording yet.',
    'Show more', 'Recording', 'Expires $WHEN$', 'Expires soon', 'Autopilot']) {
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

test('thumbnail preparation is serial, offline and preserves a chosen frame when released', async () => {
  let finishSeek;
  const loaded = [];
  const scrolls = [];
  let destroyed = 0;
  const iframe = {
    contentWindow: { scrollTo: ({ left, top }) => scrolls.push([left, top]) },
    contentDocument: { getAnimations: () => [], querySelectorAll: () => [] }
  };
  const key = ['a', 'second', 1, 2];
  const event = { t: 500, type: 'ext:dom-snapshot', payload: { html: '<p>frame</p>', scrollX: 20, scrollY: 140 } };
  const context = vm.createContext({
    previewQueue: new Set(), preparingPreview: false, PREVIEW_LOAD_TIMEOUT_MS: 3000, setTimeout, clearTimeout,
    store: { async readPreviewFrame(id, cached) { loaded.push([id, cached]); return id === 'a' ? { key, event } : null; } },
    kit: { createPlayer({ recording, inert, loadAssets }) {
      assert.equal(recording.length, 1);
      assert.equal(recording[0], event);
      assert.equal(inert, true);
      assert.equal(loadAssets, false);
      return {
        seek: () => new Promise(resolve => { finishSeek = resolve; }),
        destroy: () => { destroyed++; }
      };
    } }
  });
  vm.runInContext(pageJs.slice(pageJs.indexOf('  function releasePreview('), pageJs.indexOf('  function createSessionCard(')), context);
  const card = { id: 'a', nearby: true, mirror: { querySelector: () => iframe }, poster: { classList: { add() {}, remove() {} } } };
  const missing = { ...card, id: 'b' };
  context.previewQueue.add(card);
  context.previewQueue.add(missing);
  const ready = context.preparePreviews();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(loaded, [['a', undefined]]);
  finishSeek();
  await ready;
  assert.deepEqual(loaded, [['a', undefined], ['b', undefined]]);
  assert.deepEqual(scrolls, [[20, 140]]);
  context.releasePreview(card);
  assert.equal(destroyed, 1);
  assert.equal(card.player, null);
  assert.deepEqual(card.frameKey, key);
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
