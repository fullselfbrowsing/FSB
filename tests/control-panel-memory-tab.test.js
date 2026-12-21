'use strict';

/**
 * The control panel's Memory tab after the site crawler was removed:
 *
 *   - Session History lives in Memory, ahead of the memory list. A row whose
 *     session has a page recording shows a compact preview and recording
 *     details. Watch starts the look-only player in its own tab.
 *   - "FSB Verified" draws the showcase About page graph from
 *     byte-identical copies of its renderer and data snapshot, with a
 *     highlight search, an Overview/Expanded toggle (44px, focus visible), a
 *     hint, and a category legend in the colours the canvas draws. Drag,
 *     zoom and hover work; the pointer-only canvas stays hidden from
 *     assistive technology and the legend is its text. It renders on the
 *     first visit, pauses off the tab, and never orbits under reduced motion,
 *     where the renderer still draws a frame for each drag, zoom, highlight
 *     or detail switch.
 *   - The crawler, its research results, saved site maps and the per-memory
 *     site graph stay removed, and their old data is cleared on install and
 *     update.
 *
 * Plain Node + fs + vm. No browser.
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

let passed = 0;
let failed = 0;
function check(condition, label, detail) {
  if (condition) {
    passed += 1;
    console.log('  PASS: ' + label);
  } else {
    failed += 1;
    console.log('  FAIL: ' + label + (detail ? ' (' + detail + ')' : ''));
  }
}

// A top-level function or block, from its first line to the first line that
// closes it at column zero.
function sliceTopLevel(source, header, closer) {
  const end = closer || '\n}\n';
  const start = source.indexOf(header);
  if (start === -1) return '';
  const stop = source.indexOf(end, start);
  return stop === -1 ? '' : source.slice(start, stop + end.length);
}

const html = read('extension/ui/control_panel.html');
const options = read('extension/ui/options.js');
const css = read('extension/ui/options.css');
const background = read('extension/background.js');
const headsUp = read('extension/utils/heads-up-controller.js');

async function main() {
  console.log('\n--- the graph is the showcase About page graph ---');
  check(read('extension/lib/visualization/knowledge-graph.js') === read('showcase/js/knowledge-graph.js'),
    'the extension ships the same tested sites renderer as the showcase');
  const scripts = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
  const dataAt = scripts.indexOf('../lib/visualization/fsb-knowledge-data.js');
  const graphAt = scripts.indexOf('../lib/visualization/knowledge-graph.js');
  const optionsAt = scripts.indexOf('options.js');
  check(dataAt !== -1 && dataAt < graphAt && graphAt < optionsAt,
    'the panel loads the data snapshot, then the renderer, then options.js');
  const recordingScripts = ['../utils/page-recording-store.js', 'recording-player-lib.js',
    '../utils/recording-poster-render.js', 'recording-preview.js', 'options.js'].map((src) => scripts.indexOf(src));
  check(recordingScripts[0] >= 0 && recordingScripts.every((index, i) => i === 0 || recordingScripts[i - 1] < index),
    'the recording store, metadata library, poster renderer (Safari) and preview helper load before options.js');
  check(!scripts.includes('../dist/ui/recording-player-kit.js'), 'Memory can display posters without loading the replay engine');
  check(!/setTimeout\(initializeSessionHistory/.test(options), 'history initialization does not wait for a startup timer');
  const retiredScripts = scripts.filter((src) =>
    /site-guides\/|site-guides-viewer|d3-|site-graph|sitemap-|cross-site-patterns|site-explorer|crawler-manager/.test(src));
  check(retiredScripts.length === 0, 'the panel loads no site guide, d3, site graph, site map or crawler script',
    retiredScripts.join(', '));

  console.log('\n--- the Memory tab: sessions, memories, tested sites ---');
  const sectionOf = (id) => {
    const start = html.indexOf('<section class="content-section" id="' + id + '">');
    const end = html.indexOf('</section>', start);
    return start === -1 || end === -1 ? '' : html.slice(start, end);
  };
  const memory = sectionOf('memory');
  const logs = sectionOf('logs');
  const at = (needle) => memory.indexOf(needle);
  check(at('id="sessionList"') !== -1 && at('id="sessionList"') < at('id="memoryList"')
      && at('id="memoryList"') < at('id="memoryGraph"'),
    'Memory holds Session History, then the memory list, then the graph');
  check(!logs.includes('id="sessionList"') && !logs.includes('session-history-section') && logs.includes('id="logsDisplay"'),
    'Logs keeps the live log and no longer holds Session History');
  check((html.match(/id="sessionList"/g) || []).length === 1, 'the panel has one session list');
  const graphHost = (memory.match(/<div [^>]*id="memoryGraph"[^>]*>/) || [''])[0];
  check(/aria-hidden="true"/.test(graphHost) && !/tabindex/.test(graphHost),
    'the pointer-only graph host is hidden from assistive technology and takes no focus');
  check(memory.includes('<div class="memory-graph" id="memoryGraph" aria-hidden="true"></div>'),
    'the graph host is empty, so the renderer owns everything inside it');
  check(!/knowledgeGraphSearch|knowledgeDetailToggle|knowledgeGraphLegend|knowledgeGraphContainer|sitemap-link/.test(html),
    'the old graph toolbar ids, legend, container and Site Maps link are gone');

  const search = (memory.match(/<input [^>]*id="memoryGraphSearch"[^>]*>/) || [''])[0];
  check(/type="search"/.test(search)
      && /data-i18n-attr="placeholder:panel_9554c8e9f0,aria-label:panel_9554c8e9f0"/.test(search)
      && /aria-label="Highlight a site or category\.\.\."/.test(search),
    'the highlight search has a translated placeholder and accessible name');
  const toggle = (memory.match(/<div [^>]*id="memoryGraphDetail"[\s\S]*?<\/div>/) || [''])[0];
  check(/role="group"/.test(toggle) && /data-i18n-attr="aria-label:panel_420885a678"/.test(toggle),
    'the detail toggle is a labelled group');
  check(/<button type="button" class="detail-btn active" data-detail="simple" aria-pressed="true" data-i18n="panel_d4b1ea5708">Overview<\/button>/.test(toggle)
      && /<button type="button" class="detail-btn" data-detail="full" aria-pressed="false" data-i18n="panel_e72d5d8d0b">Expanded<\/button>/.test(toggle),
    'Overview starts pressed and Expanded is the other toggle button');
  check(at('id="memoryGraphSearch"') < at('id="memoryGraph"') && at('id="memoryGraphDetail"') < at('id="memoryGraph"')
      && at('class="memory-graph-hint"') > at('id="memoryGraph"') && at('id="memoryGraphLegend"') > at('class="memory-graph-hint"'),
    'the toolbar sits above the graph, the hint on it, the legend under it');
  check(/<span class="memory-graph-hint" aria-hidden="true">/.test(memory) && memory.includes('data-i18n="panel_d62c72c60e"'),
    'the pointer hint is translated and hidden from assistive technology, like the canvas it describes');
  check(/<ul class="memory-graph-legend" id="memoryGraphLegend" aria-labelledby="memoryGraphLegendLabel"><\/ul>/.test(memory)
      && /id="memoryGraphLegendLabel" data-i18n="panel_ae5bd31ce2"/.test(memory),
    'the legend is a list named by its translated label');

  const ruleBody = (selector) => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = css.match(new RegExp('(?:^|\\n)' + escaped + '\\s*\\{([^}]*)\\}'));
    return match ? match[1] : '';
  };
  const graphRule = ruleBody('.memory-graph');
  check(!/pointer-events:\s*none/.test(graphRule) && /touch-action:\s*none;/.test(graphRule) && /cursor:\s*grab;/.test(graphRule),
    'the graph takes pointer input: drag, pinch and hover');
  check(/height:\s*480px;/.test(graphRule), 'the graph is 480px tall on a wide window');
  const tooltip = ruleBody('.memory-graph .knowledge-graph-tooltip');
  check(/position:\s*absolute;/.test(tooltip) && /display:\s*none;/.test(tooltip) && /background:\s*var\(--bg-primary\);/.test(tooltip)
      && /pointer-events:\s*none;/.test(tooltip),
    'the hover tooltip is styled with product tokens and starts hidden until the renderer shows it');
  check(/min-height:\s*44px;/.test(ruleBody('.memory-graph-toolbar .detail-btn'))
      && /min-height:\s*44px;/.test(ruleBody('.memory-graph-search .form-input')),
    'the toggle buttons and the search field are 44px targets');
  check(/outline:\s*2px solid var\(--primary-color\);/.test(ruleBody('.memory-graph-toolbar .detail-btn:focus-visible')),
    'the toggle buttons show a focus outline');
  check(/@media \(prefers-reduced-motion: reduce\) \{\s*\.memory-graph-toolbar \.detail-btn \{\s*transition: none;/.test(css),
    'the toggle buttons do not animate under reduced motion');
  check(/background:\s*var\(--kg-dot\);/.test(ruleBody('.memory-graph-legend-dot'))
      && /background:\s*var\(--kg-dot-dark\);/.test(ruleBody('[data-theme="dark"] .memory-graph-legend-dot')),
    'a legend dot takes the light or dark colour the canvas draws');
  const actionButton = ruleBody('.session-action-btn');
  check(/min-width:\s*44px;/.test(actionButton) && /min-height:\s*44px;/.test(actionButton),
    'session row buttons, Watch included, are 44px targets');
  check(/\.session-item:focus-within \.session-item-actions\s*\{\s*opacity:\s*1;/.test(css),
    'session row buttons show while one has keyboard focus');
  check(/box-shadow:\s*var\(--fsb-focus-ring\)/.test(ruleBody('.session-action-btn:focus-visible')),
    'session row buttons show the focus ring');

  console.log('\n--- Session History previews and recording details ---');
  function sessionHarness({ storage, recordings, createPreview } = {}) {
    const observed = [];
    const previews = { observe: (card) => observed.push(card), clear: () => { observed.length = 0; } };
    const list = {
      innerHTML: '',
      querySelectorAll(selector) {
        if (selector !== '.session-recording-preview') return [];
        return Array.from(this.innerHTML.matchAll(/class="session-recording-preview" data-recording-id="([^"]+)"/g),
          ([, recordingId]) => ({ dataset: { recordingId }, querySelector: () => ({ inert: true }) }));
      }
    };
    const ctx = {
      chrome: { storage: { local: { get: storage } } },
      document: { getElementById: (id) => (id === 'sessionList' ? list : null) },
      FsbPageRecordingStore: { STATUS_RECORDING: 'recording', listRecordings: recordings },
      FsbRecordingPreview: { create: createPreview || (() => previews) },
      escapeHtml: (value) => String(value),
      formatSessionDate: () => 'log date',
      formatSessionDuration: () => 'log duration',
      addLog: () => {},
      console
    };
    vm.createContext(ctx);
    for (const script of ['utils/ui-locale.js', 'utils/panel-exact.js', 'utils/copy-exact.js', 'ui/recording-player-lib.js']) {
      vm.runInContext(read('extension/' + script), ctx);
    }
    vm.runInContext('let sessionListLoadVersion = 0; let sessionRecordingPreviews;', ctx);
    for (const signature of [
      'function fsbUiLine(', 'function fsbUiEscape(', 'function fsbUiExactKey(', 'function fsbUiSubsJson(',
      'function fsbUiHtml(', 'function fsbUiTitle(', 'async function loadSessionRecordings(',
      'function sessionRecordingDate(', 'function renderSessionRecordingMetadata(',
      'function relabelSessionRecordingMetadata(', 'function observeSessionRecordingPreviews(', 'async function loadSessionList('
    ]) vm.runInContext(sliceTopLevel(options, signature), ctx);
    return { ctx, list, observed };
  }
  const rowsOf = (markup) => new Map(markup.split(/<div class="session-item(?: session-item--recorded)?" /).slice(1)
    .map((row) => [(/data-session-id="([^"]*)"/.exec(row) || [])[1], row]));
  const makeSession = (id) => ({ id, task: id, startTime: 1, endTime: 2, actionCount: 1, status: 'completed' });
  const sessions = ['session_recorded', 'session_plain', 'session_live', 'constructor'].map(makeSession);
  const startedAt = Date.UTC(2026, 11, 4, 15, 20, 5);
  const savedRow = {
    id: 'r1', historySessionId: 'session_recorded', status: 'finished', chunkCount: 4,
    startedAt, endedAt: startedAt + 75_000, tracks: { t1: { endedAt: startedAt + 15_000 } }, bytes: 1_600_000
  };
  const liveRow = { ...savedRow, id: 'live', historySessionId: 'session_live', status: 'recording' };
  const index = { session_recorded: { recordingId: 'not-newest', state: 'ready', startedAt, durationMs: 80_000 },
    session_plain: { recordingId: 'stale', state: 'ready' } };
  const savedBag = { fsbSessionIndex: sessions, fsbPageRecordingIndex: index };
  const saved = sessionHarness({ storage: async () => savedBag, recordings: async () => [
    savedRow, { ...savedRow, id: 'old', startedAt: startedAt - 1000 },
    { ...savedRow, id: 'empty', chunkCount: 0, startedAt: startedAt + 1000 }, liveRow
  ] });
  await saved.ctx.loadSessionList();
  const rows = rowsOf(saved.list.innerHTML);
  const recorded = rows.get('session_recorded');
  const live = rows.get('session_live');
  const plain = rows.get('session_plain');
  const localDate = (language) => new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'medium' }).format(startedAt);
  check(recorded.includes('data-recording-id="r1"') && !recorded.includes('old') && !recorded.includes('empty'),
    'the preview uses the newest playable recording, even when the mirrored index points to an older one');
  check(/session-recording-mirror" inert aria-hidden="true"/.test(recorded)
      && /data-action="watch"[\s\S]*?visually-hidden[\s\S]*?Watch session/.test(recorded),
    'the preview is inert and its Play control has an accessible name');
  check(recorded.includes('Recorded ' + localDate('en')) && recorded.includes('Duration 0:15') && recorded.includes('Size 1.6 MB')
      && !recorded.includes('log date') && !recorded.includes('log duration'),
    'the recorded row shows its precise start time, tab duration and stored size');
  check(live.includes('>Recording</span>') && !live.includes('data-i18n-en="Duration'),
    'a live row describes recording state while there is no final duration');
  check(plain.includes('log date') && plain.includes('log duration') && !plain.includes('data-action="watch"')
      && !rows.get('constructor').includes('data-action="watch"'),
    'log-only rows keep their details without a preview even when the mirrored index is stale');
  check(saved.observed.map((card) => card.id).join() === 'r1,live'
      && saved.observed.every((card) => card.mirror.inert),
    'only playable recordings are observed by the lazy thumbnail renderer');

  const de = JSON.parse(read('extension/_locales/de/messages.json'));
  saved.ctx.fsbUiLocale.setCatalog('de', saved.ctx.fsbUiLocale.parseMessages(de));
  saved.ctx.fsbUiLocale.setOverride('de');
  const dateNode = { dataset: { recordingStartedAt: String(startedAt) } };
  const sizeNode = { dataset: { recordingBytes: String(savedRow.bytes) } };
  saved.ctx.relabelSessionRecordingMetadata({ querySelectorAll: (selector) =>
    selector === '[data-recording-started-at]' ? [dateNode] : [sizeNode] });
  check(dateNode.innerHTML.includes('Aufgenommen am ' + localDate('de')) && sizeNode.innerHTML.includes('Größe 1,6'),
    'switching language refreshes the recording labels, date and size in place');

  const unavailable = sessionHarness({
    storage: async () => savedBag,
    recordings: async () => { throw new Error('IndexedDB unavailable'); },
    createPreview() { throw new Error('Previews unavailable'); }
  });
  await unavailable.ctx.loadSessionList();
  const fallbackRows = rowsOf(unavailable.list.innerHTML);
  const fallback = fallbackRows.get('session_recorded');
  check(fallback.includes('data-recording-id="not-newest"') && fallback.includes('data-action="watch"')
      && fallback.includes('Recorded ' + localDate('en')) && fallback.includes('Duration 1:20')
      && !fallback.includes('data-recording-bytes') && !fallbackRows.get('constructor').includes('data-action="watch"'),
    'the mirrored index keeps Watch and known metadata when storage or preview rendering fails');

  let finishOldRead;
  let calls = 0;
  const refreshed = sessionHarness({ storage: async () => savedBag, recordings: () => {
    calls += 1;
    if (calls === 1) return new Promise((resolve) => { finishOldRead = resolve; });
    return Promise.resolve([savedRow]);
  } });
  const oldLoad = refreshed.ctx.loadSessionList();
  await new Promise((resolve) => setImmediate(resolve));
  if (!finishOldRead) throw new Error('Expected the older recording read to be pending');
  await refreshed.ctx.loadSessionList();
  finishOldRead([]);
  await oldLoad;
  check(refreshed.observed.map((card) => card.id).join() === 'r1',
    'an older asynchronous refresh cannot replace a newer set of preview rows');
  await refreshed.ctx.loadSessionList();
  check(refreshed.observed.length === 1, 'refresh releases the previous set of thumbnail observers');

  const clicks = {};
  const opened = [];
  const historyCtx = {
    document: { getElementById: (id) => (id === 'sessionList' ? { addEventListener: (type, fn) => { clicks[type] = fn; } } : null) },
    loadSessionList: () => {},
    clearAllSessions: () => {},
    viewSession: (id) => opened.push('view:' + id),
    downloadSessionLogs: () => {},
    deleteSession: () => {},
    openRecordingPlayer: (id) => opened.push('watch:' + id)
  };
  vm.createContext(historyCtx);
  vm.runInContext(sliceTopLevel(options, 'function initializeSessionHistory() {'), historyCtx);
  historyCtx.initializeSessionHistory();
  const item = { dataset: { sessionId: 'session_recorded', storageBackend: 'legacy-v1' } };
  const watchButton = { dataset: { action: 'watch' } };
  let stopped = false;
  clicks.click({
    target: { closest: (selector) => (selector === '.session-action-btn' ? watchButton : selector === '.session-item' ? item : null) },
    stopPropagation: () => { stopped = true; }
  });
  check(opened.join() === 'watch:session_recorded' && stopped,
    'a click on Watch opens the player for that row and not its log view');

  const tabs = [];
  const playerCtx = {
    chrome: {
      runtime: { getURL: (rel) => 'chrome-extension://fsb/' + rel },
      tabs: { create: (props) => tabs.push(props) }
    }
  };
  vm.createContext(playerCtx);
  vm.runInContext(sliceTopLevel(options, 'function openRecordingPlayer(sessionId) {'), playerCtx);
  playerCtx.openRecordingPlayer('session_1 & co/x?y');
  check(tabs.length === 1 && tabs[0].active === true
      && tabs[0].url === 'chrome-extension://fsb/ui/recording-player.html?session=' + encodeURIComponent('session_1 & co/x?y') + '&autoplay=1',
    'Watch opens and starts the look-only recording player for that session in a new tab');
  const playerUrl = "chrome.runtime.getURL('ui/recording-player.html?session=' + encodeURIComponent(sessionId)";
  check(options.includes(playerUrl) && headsUp.includes("getURL('ui/recording-player.html?session=' + encodeURIComponent("),
    'the control panel and the bar open the same player route');

  console.log('\n--- the graph controller ---');
  const controller = sliceTopLevel(options, 'const memoryGraph = (() => {', '\n})();\n');
  check(controller.length > 0, 'options.js defines the memoryGraph controller');
  const dataCtx = { window: {} };
  dataCtx.self = dataCtx;
  vm.createContext(dataCtx);
  vm.runInContext(read('extension/lib/visualization/fsb-knowledge-data.js'), dataCtx);
  const groups = dataCtx.window.FSB_TESTED_SITES;
  const categories = groups.map(group => group.name);

  function graphHarness(reducedMotion) {
    const calls = [];
    const on = { window: {}, document: {}, media: null, theme: null, observed: 0, locale: null };
    const media = { matches: reducedMotion, addEventListener: (type, fn) => { on.media = fn; } };
    const host = {};
    const listened = () => {
      const listeners = {};
      return { listeners, addEventListener: (type, fn) => { listeners[type] = fn; } };
    };
    const makeButton = (detail, pressed) => {
      const classes = new Set(pressed ? ['active'] : []);
      const attrs = { 'aria-pressed': pressed ? 'true' : 'false' };
      const button = {
        dataset: { detail },
        attrs,
        classes,
        classList: { toggle: (name, onState) => (onState ? classes.add(name) : classes.delete(name)) },
        setAttribute: (name, value) => { attrs[name] = String(value); }
      };
      button.closest = (selector) => (selector === '.detail-btn[data-detail]' ? button : null);
      return button;
    };
    const buttons = { simple: makeButton('simple', true), full: makeButton('full', false) };
    const toggle = listened();
    const search = Object.assign(listened(), { value: '' });
    const legend = { items: [], replaceChildren(...nodes) { this.items = nodes; } };
    const subtitle = { replaceChildren(...nodes) { this.children = nodes; } };
    const makeNode = (tagName) => {
      const node = { tagName, className: '', textContent: '', attrs: {}, vars: {}, children: [] };
      node.style = { setProperty: (name, value) => { node.vars[name] = value; } };
      node.setAttribute = (name, value) => { node.attrs[name] = String(value); };
      node.append = (...children) => { node.children.push(...children); };
      return node;
    };
    const elements = { memoryGraph: host, memoryGraphDetail: toggle, memoryGraphSearch: search, memoryGraphLegend: legend, memoryGraphSubtitle: subtitle };
    const ctx = {
      prefix: 'tr:',
      window: {
        addEventListener: (type, fn) => { on.window[type] = fn; },
        matchMedia: () => media,
        FSB_TESTED_SITES: groups
      },
      document: {
        hidden: false,
        documentElement: {},
        getElementById: (id) => (Object.prototype.hasOwnProperty.call(elements, id) ? elements[id] : null),
        querySelectorAll: (selector) => (selector === '#memoryGraphDetail .detail-btn[data-detail]' ? [buttons.simple, buttons.full] : []),
        createElement: makeNode,
        addEventListener: (type, fn) => { on.document[type] = fn; }
      },
      MutationObserver: function (fn) { this.observe = () => { on.observed += 1; on.theme = fn; }; },
      KnowledgeGraph: {
        render: (el, opts) => calls.push('render:' + (el === host) + ':' + (opts && opts.detailLevel)),
        pause: () => calls.push('pause'),
        resume: () => calls.push('resume'),
        refresh: () => calls.push('refresh'),
        setDetailLevel: (level) => calls.push('detail:' + level),
        highlight: (query) => calls.push('highlight:' + query)
      },
      fsbUiLine: (english, subs) => ctx.prefix + (subs ? english.replace(/\$COUNT\$/g, String(subs.count)) : english),
      fsbUiLocale: { onChange: (fn) => { on.locale = fn; } }
    };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(controller + '\nthis.__memoryGraph = memoryGraph;', ctx);
    return { graph: ctx.__memoryGraph, on, media, ctx, buttons, toggle, search, legend, subtitle, take: () => calls.splice(0).join() };
  }

  {
    const h = graphHarness(false);
    check(Object.keys(h.on.window).length === 0 && Object.keys(h.on.document).length === 0 && h.on.observed === 0
        && h.on.locale === null && h.take() === '',
      'loading options.js starts no graph work and adds no listener');
    h.graph.leave();
    check(h.take() === '', 'leaving Memory before it was shown does nothing');
    h.graph.enter();
    check(h.take() === 'render:true:simple', 'the first visit renders the Overview graph into #memoryGraph');
    const labels = h.ctx.window.__FSB_CATEGORY_LABELS || {};
    const missing = categories.filter((name) => labels[name] !== 'tr:' + name);
    check(categories.length > 0 && missing.length === 0,
      'every category the snapshot draws has a translated label (' + categories.length + ')', missing.join(', '));
    check(typeof h.on.window.resize === 'function' && typeof h.on.document.visibilitychange === 'function'
        && h.on.observed === 1 && typeof h.on.locale === 'function' && typeof h.on.media === 'function',
      'the first visit adds the resize, visibility, theme, language and motion listeners');
    h.graph.leave();
    check(h.take() === 'pause', 'leaving Memory pauses the graph');
    h.graph.enter();
    check(h.take() === 'resume', 'coming back resumes it without a second render');
    h.on.window.resize();
    check(h.take() === '', 'with motion allowed a resize leaves the running graph alone');
    h.on.locale();
    check(h.take() === 'refresh', 'a language change relabels the graph in place');
    h.media.matches = true;
    h.on.media();
    check(h.take() === 'pause', 'turning reduced motion on stops the orbit');
  }

  {
    const h = graphHarness(true);
    h.graph.enter();
    check(h.take() === 'render:true:simple,pause', 'with reduced motion the first visit draws one still frame');
    h.on.window.resize();
    check(h.take() === 'resume,pause', 'a resize redraws the still frame once');
    h.on.theme();
    check(h.take() === 'resume,pause', 'a theme change redraws the still frame once');
    h.ctx.document.hidden = true;
    h.on.document.visibilitychange();
    check(h.take() === '', 'a hidden page draws nothing');
    h.ctx.document.hidden = false;
    h.graph.leave();
    h.take();
    h.on.window.resize();
    check(h.take() === '', 'off the Memory tab nothing is redrawn');
    h.graph.enter();
    check(h.take() === 'resume,pause', 'coming back under reduced motion draws one still frame');
    h.media.matches = false;
    h.on.media();
    check(h.take() === 'resume', 'turning reduced motion off starts the orbit again');
  }

  console.log('\n--- the toolbar, the legend and the tooltip copy ---');
  {
    const h = graphHarness(false);
    h.search.value = 'git'; // a value the browser kept in the field
    h.graph.enter();
    check(h.take() === 'render:true:simple,highlight:git', 'the first visit renders Overview and applies a search already in the field');
    const expected = groups;
    const [before, count, after] = h.subtitle.children;
    const total = groups.reduce((sum, group) => sum + group.sites.length, 0);
    check(before === 'tr:Battle-tested on ' && count.tagName === 'strong' && count.textContent === total.toLocaleString('en')
        && after.startsWith(' sites.'), 'the subtitle emphasizes the total number of sites in the graph');
    const items = h.legend.items;
    const wrong = items.filter((item, i) => {
      const want = expected[i] || {};
      const [dot, name, count] = item.children;
      return item.tagName !== 'li' || item.className !== 'memory-graph-legend-item' || item.children.length !== 3
        || dot.className !== 'memory-graph-legend-dot' || dot.attrs['aria-hidden'] !== 'true'
        || dot.vars['--kg-dot'] !== want.color || dot.vars['--kg-dot-dark'] !== want.colorDark
        || name.textContent !== 'tr:' + want.name
        || count.className !== 'memory-graph-legend-count' || count.attrs.translate !== 'no' || count.textContent !== String(want.sites.length);
    });
    check(items.length === expected.length && wrong.length === 0,
      'the legend lists every category in snapshot order with its light and dark colours, translated name and site count');

    const copy = h.ctx.window.__FSB_GRAPH_COPY || {};
    check(copy.siteCount(1) === 'tr:1 site' && copy.siteCount(2) === 'tr:2 sites'
        && copy.benchmarkTasks === 'tr:Benchmark tasks completed'
        && copy.session === 'tr:Recorded session'
        && copy.readThread === 'tr:Read an existing email conversation.',
      'tooltips translate counts, evidence sources and the recorded workflow');

    h.toggle.listeners.click({ target: h.buttons.full });
    check(h.take() === 'detail:full' && h.buttons.full.attrs['aria-pressed'] === 'true' && h.buttons.full.classes.has('active')
        && h.buttons.simple.attrs['aria-pressed'] === 'false' && !h.buttons.simple.classes.has('active'),
      'Expanded switches the graph and shows as pressed');
    h.toggle.listeners.click({ target: h.buttons.full });
    h.toggle.listeners.click({ target: { closest: () => null } });
    check(h.take() === '', 'pressing Expanded again, or the gap between the buttons, changes nothing');
    h.search.value = 'amazon';
    h.search.listeners.input();
    check(h.take() === 'highlight:amazon', 'typing in the search highlights the matching nodes');
    h.graph.leave();
    h.graph.enter();
    check(h.take() === 'pause,resume', 'leaving and coming back keeps Expanded without a second render');
    h.toggle.listeners.click({ target: h.buttons.simple });
    check(h.take() === 'detail:simple' && h.buttons.simple.attrs['aria-pressed'] === 'true'
        && h.buttons.full.attrs['aria-pressed'] === 'false', 'Overview switches back');

    h.ctx.prefix = 'de:';
    h.on.locale();
    check(h.subtitle.children[0].startsWith('de:') && h.subtitle.children[1].tagName === 'strong',
      'changing the language preserves the emphasis on the site total');
    check(h.take() === 'refresh' && h.legend.items.length === groups.length
        && h.legend.items.every((item, i) => item.children[1].textContent === 'de:' + expected[i].name)
        && h.ctx.window.__FSB_GRAPH_COPY.siteCount(2) === 'de:2 sites' && h.ctx.window.__FSB_GRAPH_COPY.session === 'de:Recorded session',
      'a language change relabels the legend, the canvas and the tooltips');
  }

  {
    const h = graphHarness(true);
    h.search.value = 'mail';
    h.graph.enter();
    check(h.take() === 'render:true:simple,pause,highlight:mail',
      'under reduced motion a search already in the field is applied after the pause, so it is drawn as a still frame');
    h.toggle.listeners.click({ target: h.buttons.full });
    h.search.value = 'news';
    h.search.listeners.input();
    check(h.take() === 'detail:full,highlight:news',
      'under reduced motion the toggle and the search never resume the orbit (the renderer draws a still frame)');
  }

  console.log('\n--- the renderer answers input while paused ---');
  {
    const queue = new Map();
    let frameId = 0;
    let drawn = 0;
    const ctx2d = new Proxy({ clearRect: () => { drawn += 1; } }, {
      get: (target, key) => (key in target ? target[key] : () => {}),
      set: (target, key, value) => { target[key] = value; return true; }
    });
    const handlers = {};
    const box = () => ({ left: 0, top: 0, width: 900, height: 480 });
    const canvas = {
      style: {}, className: '', clientWidth: 900, clientHeight: 480, width: 0, height: 0,
      getContext: () => ctx2d,
      addEventListener: (type, fn) => { handlers[type] = fn; },
      getBoundingClientRect: box,
      remove() {}
    };
    const container = { clientWidth: 900, clientHeight: 480, appendChild() {}, closest: () => null, getBoundingClientRect: box };
    const sandbox = {
      Option: class { constructor(text, value) { this.text = text; this.value = value; } },
      document: {
        hidden: false,
        documentElement: { getAttribute: () => 'light' },
        createElement: (tag) => (tag === 'canvas' ? canvas : { style: {}, remove() {} })
      },
      getComputedStyle: () => ({ getPropertyValue: () => '' }),
      requestAnimationFrame: (fn) => { frameId += 1; queue.set(frameId, fn); return frameId; },
      cancelAnimationFrame: (id) => { queue.delete(id); },
      performance: { now: () => 1000 },
      devicePixelRatio: 1,
      addEventListener() {},
      removeEventListener() {}
    };
    sandbox.window = sandbox;
    sandbox.self = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(read('extension/lib/visualization/fsb-knowledge-data.js'), sandbox);
    vm.runInContext(read('extension/lib/visualization/knowledge-graph.js'), sandbox);
    const kg = sandbox.KnowledgeGraph;
    const flush = () => {
      const pending = [...queue.values()];
      queue.clear();
      pending.forEach((fn) => fn(1000));
    };

    const evidenceOutput = {};
    const siteList = { replaceChildren(...options) { this.options = options; } };
    kg.render(container, { detailLevel: 'simple', evidenceOutput, siteList });
    const state = container._knowledgeGraphState;
    check(siteList.options.some(option => option.value === 'Gmail' && option.text === 'mail.google.com'),
      'autocomplete pairs a selectable service name with its full hostname');
    check(drawn === 1 && state && state.running, 'render draws its first frame at once');
    kg.pause();
    flush();
    check(drawn === 1 && queue.size === 0, 'a paused graph draws nothing on its own');
    kg.highlight('git');
    kg.highlight('gMaIl');
    check(!evidenceOutput.hidden && evidenceOutput.innerHTML.includes('mail.google.com')
      && state.nodes.some(node => node.isCat && node.fullLabel.includes('Gmail')),
      'a service name finds the hostname and its category in Overview');
    kg.highlight('google');
    check(!evidenceOutput.hidden && evidenceOutput.innerHTML.includes('<bdi dir="ltr">google.com</bdi>'),
      'an exact service name wins when other services share the brand');
    kg.highlight('mail.google.com');
    check(!evidenceOutput.hidden && evidenceOutput.innerHTML.includes('Recorded session')
      && evidenceOutput.innerHTML.includes('Read an existing email conversation.'), 'search exposes recorded session evidence');
    kg.highlight('github.com');
    check(!evidenceOutput.hidden && evidenceOutput.innerHTML.includes('Benchmark tasks completed')
      && evidenceOutput.innerHTML.includes('lang="en"'), 'search exposes a reviewed benchmark example in its original language');
    check(queue.size === 1, 'highlights while paused ask for one frame, however many arrive before it');
    flush();
    check(drawn === 2 && queue.size === 0 && !state.running, 'and draw it once without restarting the loop');
    const rotY = state.rotY;
    handlers.mousedown({ clientX: 100, clientY: 100 });
    handlers.mousemove({ clientX: 180, clientY: 120 });
    flush();
    check(state.rotY !== rotY && drawn === 3 && queue.size === 0, 'a drag while paused turns the still graph');
    handlers.mouseup();
    check(state.momentumX === 0 && state.momentumY === 0, 'letting go of a drag on a paused graph leaves no spin for later');
    const zoom = state.zoom;
    let prevented = false;
    const wheel = (ctrlKey) => handlers.wheel({ ctrlKey, metaKey: false, deltaY: 40, preventDefault: () => { prevented = true; } });
    wheel(false);
    check(state.zoom === zoom && !prevented && queue.size === 0, 'a plain scroll over the graph is left to the page');
    wheel(true);
    flush();
    check(state.zoom < zoom && prevented && drawn === 4, 'Ctrl + scroll zooms the paused graph and draws it');

    const overviewNodes = state.nodes.length;
    const zoomed = state.zoom;
    kg.setDetailLevel('full');
    const categoryNodes = state.nodes.filter(node => node.isCat);
    check(categoryNodes.length === groups.length && categoryNodes.every((node, index) => {
      const group = groups[index];
      return node.label === group.name && node.siteCount === group.sites.length
        && node.color === group.color && node.colorDark === group.colorDark;
    }), 'expanded canvas categories use the same names, counts and colours as the legend');
    const fit = state.zoom;
    check(state.nodes.length > overviewNodes && fit !== zoomed && state.zoomAnimId === null && queue.size === 1,
      'Expanded while paused takes its fitted zoom at once and asks for one frame');
    flush();
    check(drawn === 5, 'and draws it');
    const gmail = state.projected.find(point => point.node.evidence?.host === 'mail.google.com');
    check(gmail?.node.label === 'Gmail', 'Expanded labels the Gmail node with its service name');
    handlers.mousemove({ clientX: gmail.x, clientY: gmail.y });
    check(state.tooltip.style.display === 'block' && state.tooltip.innerHTML.includes('mail.google.com')
      && state.tooltip.innerHTML.includes('Read an existing email conversation.'), 'hover reveals the domain and task evidence');
    kg.resume();
    check(Math.abs(state.zoom - fit) < 1e-9 && fit < 0.82,
      'resuming in Expanded keeps the fitted zoom instead of the closer default (' + fit.toFixed(3) + ')');
    kg.setDetailLevel('simple');
    check(state.zoom === fit && state.zoomAnimId !== null, 'while running, a detail switch animates its zoom');
    kg.destroy(container);
    check(queue.size === 0, 'destroy cancels every pending frame');

    sandbox.FSB_TESTED_SITES = [{ name: 'Utilities', sites: [{ host: 'example.org', example: 'Example task.' }] }];
    kg.render(container, { detailLevel: 'full', evidenceOutput, siteList });
    kg.highlight('example.org');
    check(container._knowledgeGraphState.nodes.some(node => node.label === 'example.org')
      && siteList.options[0].value === 'example.org' && !evidenceOutput.hidden, 'sites without a known name use their hostname');
    kg.destroy(container);
  }

  const wrapper = sliceTopLevel(options, 'function initializeSectionRefresh() {');
  const switchSection = sliceTopLevel(options, 'function switchSection(sectionId) {');
  check(/if \(sectionId === 'memory' && !document\.querySelector\('#sessionList \.session-item\.expanded'\)\) \{\s*loadSessionList\(\);/.test(switchSection),
    'the initial hash and subsequent navigation load sessions immediately unless details are open');
  check(/if \(section === 'memory'\) \{\s*loadMemoryDashboard\(\);\s*memoryGraph\.enter\(\);\s*\} else \{\s*memoryGraph\.leave\(\);\s*\}/.test(wrapper),
    'entering Memory reloads the memories and starts the graph; leaving pauses the graph');
  check(options.includes("if (document.getElementById('memory')?.classList.contains('active')) memoryGraph.enter();"),
    'a panel opened straight onto Memory starts the graph');

  console.log('\n--- old crawler data is cleared on install and update ---');
  const purge = sliceTopLevel(background, 'const RETIRED_SITE_MAP_STORAGE_KEYS');
  async function runPurge(memories, { removeThrows = false, withStore = true } = {}) {
    const removed = [];
    const deleted = [];
    const warnings = [];
    const ctx = {
      chrome: {
        storage: {
          local: {
            remove: async (keys) => {
              if (removeThrows) throw new Error('storage unavailable');
              removed.push(...keys);
            }
          }
        }
      },
      console: { warn: (...args) => warnings.push(args.join(' ')) }
    };
    if (withStore) {
      ctx.memoryStorage = {
        getAll: async () => memories.slice(),
        delete: async (id) => { deleted.push(id); return true; }
      };
    }
    vm.createContext(ctx);
    vm.runInContext(purge + '\nthis.__purge = clearRetiredSiteMapData;', ctx);
    await ctx.__purge();
    return { removed, deleted, warnings };
  }
  const stored = [
    { id: 'm1', type: 'semantic', typeData: { category: 'site_map', sitePattern: {} } },
    { id: 'm2', type: 'semantic', typeData: { category: 'cross_site_pattern', sitePattern: {} } },
    { id: 'm3', type: 'semantic', typeData: { category: 'selector' } },
    { id: 'm4', type: 'task', typeData: {} },
    { id: 'm5', type: 'episodic' }
  ];
  const run = await runPurge(stored);
  check(run.removed.join() === 'fsbResearchData,fsbResearchIndex,autoRefineSiteMaps',
    'the research results and the auto-refine setting are removed', run.removed.join());
  check(run.deleted.join() === 'm1,m2' && run.warnings.length === 0,
    'saved site maps and the cross-site pattern summary are deleted; every other memory stays');
  const storeless = await runPurge(stored, { withStore: false });
  check(storeless.removed.length === 3 && storeless.deleted.length === 0 && storeless.warnings.length === 0,
    'without the memory store the keys are still removed');
  const broken = await runPurge(stored, { removeThrows: true });
  check(broken.warnings.length === 1 && broken.deleted.length === 0, 'a storage failure is logged, not thrown');
  const listenerStart = background.indexOf('chrome.runtime.onInstalled.addListener(async (details) => {');
  const listener = listenerStart === -1 ? '' : background.slice(listenerStart, background.indexOf('\n});', listenerStart));
  check((background.match(/await clearRetiredSiteMapData\(\);/g) || []).length === 1
      && /await clearRetiredSignInKeys\(\);\s*await clearRetiredSiteMapData\(\);/.test(listener),
    'onInstalled clears it on every install and update, after the old sign-in keys');

  console.log('\n--- the site crawler stays removed ---');
  const retiredFiles = [
    'extension/utils/site-explorer.js',
    'extension/utils/crawler-manager.js',
    'extension/lib/memory/sitemap-converter.js',
    'extension/lib/memory/sitemap-refiner.js',
    'extension/lib/memory/cross-site-patterns.js',
    'extension/lib/visualization/site-graph.js',
    'extension/ui/site-guides-viewer.js',
    'extension/site-maps'
  ];
  const present = retiredFiles.filter((rel) => fs.existsSync(path.join(ROOT, rel)));
  check(present.length === 0, 'the crawler, site map and site graph files are gone', present.join(', '));
  check(!read('extension/manifest.json').includes('site-maps/'), 'the manifest exposes no bundled site maps');
  const retiredActions = ['getSiteMap', 'checkSiteMap', 'startExplorer', 'stopExplorer', 'getExplorerStatus',
    'getResearchList', 'getResearchData', 'deleteResearch', 'showCrawlOverlay', 'updateCrawlOverlay',
    'hideCrawlOverlay', 'getExplorerData', 'explorerStatusUpdate', 'siteMapSaved'];
  const pages = {
    background,
    options,
    headsUp,
    messaging: read('extension/content/messaging.js'),
    'ai-integration': read('extension/ai/ai-integration.js')
  };
  const stillWired = [];
  for (const [name, source] of Object.entries(pages)) {
    for (const action of retiredActions) if (source.includes("'" + action + "'")) stillWired.push(name + ': ' + action);
  }
  check(stillWired.length === 0, 'no page sends or handles a crawler or site map message', stillWired.join(', '));
  check(!read('extension/config/config.js').includes('autoRefineSiteMaps') && !options.includes('autoRefineSiteMaps')
      && !html.includes('autoRefineSiteMaps'),
    'the auto-refine setting is gone from the schema and the panel');
  check(!html.includes('id="btnImportMemories"') && !html.includes('id="memoryImportFileInput"'),
    'the unwired memory Import button is gone');
}

main().then(() => {
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed === 0 ? 0 : 1);
}, (error) => {
  console.error(error);
  process.exit(1);
});
