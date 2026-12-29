import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import test from 'node:test';
import vm from 'node:vm';
import { fsbRunGuardedPageScript, blockedPageScriptResult } from '../extension/ai/tool-executor.js';

// Node 20 has no global WebSocket; reuse the mcp package's ws client there.
const WebSocketClient = globalThis.WebSocket
  ?? createRequire(import.meta.url)('../mcp/node_modules/ws');

const chrome = [process.env.FSB_CHROME_BIN,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium'].find(value => value && existsSync(value));

let nextRequestId = 1;

function cdp(ws, method, params = {}) {
  const requestId = nextRequestId++;
  return new Promise((resolve, reject) => {
    const listener = event => {
      const message = JSON.parse(event.data);
      if (message.id !== requestId) return;
      ws.removeEventListener('message', listener);
      if (message.error) reject(new Error(message.error.message));
      else resolve(message.result);
    };
    ws.addEventListener('message', listener);
    ws.send(JSON.stringify({ id: requestId, method, params }));
  });
}

async function evaluate(ws, expression) {
  const result = await cdp(ws, 'Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result?.value;
}

async function openFixture(name, fixture = new URL(`./fixtures/${name}`, import.meta.url).href) {
  const profile = mkdtempSync(join(tmpdir(), 'fsb-browser-actions-'));
  // The mock keychain keeps macOS from showing a "Keychain Not Found" dialog
  // when the suite runs with HOME pointed at a temporary folder.
  const child = spawn(chrome, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--use-mock-keychain',
    '--remote-debugging-port=0', '--enable-unsafe-extension-debugging', `--user-data-dir=${profile}`, fixture
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  let launchError, launchStderr = '';
  child.once('error', error => { launchError = error; });
  child.stderr.on('data', chunk => { launchStderr = (launchStderr + chunk).slice(-8192); });
  let ws;
  const close = async () => {
    ws?.close();
    // Chrome keeps writing its profile until it exits; removing it earlier races.
    const exited = launchError || child.exitCode !== null || child.signalCode !== null
      ? Promise.resolve()
      : new Promise(resolve => child.once('exit', resolve));
    child.kill('SIGTERM');
    await Promise.race([exited, sleep(5000)]);
    // On Linux, Chrome's helper processes outlive the browser briefly and can
    // still write into the profile, so give them a few seconds to finish. A
    // leftover temp profile is harmless and must not fail the test.
    for (let attempt = 1; attempt <= 10; attempt++) {
      try {
        rmSync(profile, { recursive: true, force: true, maxRetries: 2, retryDelay: 100 });
        return;
      } catch (error) {
        if (attempt === 10) console.warn(`Left Chrome test profile ${profile}: ${error.code}`);
        else await sleep(500);
      }
    }
  };
  try {
    let port;
    // Cold Chrome startup can exceed ten seconds on shared CI runners.
    const launchDeadline = Date.now() + 30000;
    while (Date.now() < launchDeadline) {
      if (launchError) throw launchError;
      if (child.exitCode !== null || child.signalCode !== null) {
        throw new Error(`Chrome exited before opening its debugging port (${child.exitCode ?? child.signalCode}): ${launchStderr}`);
      }
      const portFile = join(profile, 'DevToolsActivePort');
      if (existsSync(portFile)) {
        const candidate = Number(readFileSync(portFile, 'utf8').split('\n')[0]);
        if (Number.isInteger(candidate) && candidate > 0) {
          port = candidate;
          break;
        }
      }
      await sleep(100);
    }
    assert.ok(port, `Chrome debugging port did not open within 30 seconds: ${launchStderr}`);
    let target;
    for (let i = 0; i < 100; i++) {
      const pages = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      target = pages.find(page => page.type === 'page' && page.url.includes(name));
      if (target) break;
      await sleep(100);
    }
    assert.ok(target, 'fixture tab opened');
    ws = new WebSocketClient(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });
    let loaded = false;
    for (let i = 0; i < 100; i++) {
      loaded = await evaluate(ws, `location.href === ${JSON.stringify(fixture)} && document.readyState === 'complete'`);
      if (loaded) break;
      await sleep(100);
    }
    assert.ok(loaded, 'fixture document and scripts loaded');
    const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
    return { ws, close, debuggerUrl: target.webSocketDebuggerUrl, browserDebuggerUrl: version.webSocketDebuggerUrl, port,
      stderr: () => launchStderr };
  } catch (error) {
    await close();
    throw error;
  }
}

// Exercise the shipped kit in Chrome so the checks include browser-initiated
// stylesheet, nested-frame and CSS image requests during parsing and replay.
test('recording playback enforces the asset switch across snapshots and mutations', { skip: !chrome }, async t => {
  const requests = [];
  const server = createServer((req, res) => {
    if (req.url === '/playback') {
      res.setHeader('Content-Type', 'text/html');
      res.end('<main></main>');
      return;
    }
    requests.push(req.url);
    res.setHeader('Cache-Control', 'no-store');
    if (req.url.endsWith('.css')) {
      res.setHeader('Content-Type', 'text/css');
      res.end('body { background-image: url(sheet-image.png) }');
    } else {
      res.end();
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const fixture = await openFixture('playback', `http://127.0.0.1:${server.address().port}/playback`);
  try {
    const kit = readFileSync(new URL('../extension/dist/ui/recording-player-kit.js', import.meta.url), 'utf8');
    await evaluate(fixture.ws, kit);
    async function exercise(loadAssets) {
      const base = location.origin + (loadAssets ? '/on/' : '/off/');
      const { STREAM, createPlayer } = globalThis.FsbRecordingPlayerKit;
      const container = document.querySelector('main');
      const payload = {
        streamSessionId: 'test', snapshotId: 1, stylesheets: [base + 'main.css'],
        html: '<div id="box">Recorded text</div><iframe></iframe>', nodeIds: ['box', 'frame'],
        inlineStyles: [
          '@import url(' + base + 'import.css);',
          '@font-face { font-family: replay; src: url(' + base + 'text.woff2) } #box { font-family: replay; color: rgb(1, 2, 3) }',
        ],
        frames: [{ kind: 'same-origin', frameNid: 'frame', html: '<p>Nested text</p>', stylesheets: [base + 'nested.css'] }],
      };
      const recording = [
        { t: 0, type: STREAM.SNAPSHOT, payload },
        { t: 10, type: STREAM.MUTATIONS, payload: {
          streamSessionId: 'test', snapshotId: 1,
          mutations: [{ op: 'attr', nid: 'box', attr: 'style', val: 'background-image: url(' + base + 'mutation.png)' }],
        } },
        { t: 20, type: STREAM.SNAPSHOT, payload: { ...payload, snapshotId: 2, stylesheets: [base + 'seek.css'] } },
      ];
      const player = createPlayer({ container, recording, loadAssets, inert: true });
      try {
        await player.seek(0);
        const doc = container.querySelector('iframe').contentDocument;
        const color = doc.defaultView.getComputedStyle(doc.querySelector('#box')).color;
        const embedded = new doc.defaultView.Image();
        embedded.src = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
        await embedded.decode();
        await player.seek(10);
        const style = doc.querySelector('#box').style.backgroundImage;
        const wait = () => new Promise(resolve => setTimeout(resolve, 100));
        const nested = doc.querySelector('iframe');
        for (let i = 0; i < 20 && !nested.contentDocument?.querySelector('p'); i++) await wait();
        const text = nested.contentDocument?.querySelector('p')?.textContent;
        await wait();
        await player.seek(20);
        await wait();
        return { color, style, text, embeddedWidth: embedded.naturalWidth };
      } finally {
        player.destroy();
      }
    }
    for (const enabled of [false, true]) {
      const output = await evaluate(fixture.ws, `(${exercise})(${enabled})`);
      assert.equal(output.color, 'rgb(1, 2, 3)');
      assert.equal(output.embeddedWidth, 1);
      assert.equal(output.text, 'Nested text');
      assert.match(output.style, /mutation\.png/);
    }
    assert.deepEqual(requests.filter(url => url.startsWith('/off/')), []);
    for (const url of ['main.css', 'import.css', 'text.woff2', 'nested.css', 'sheet-image.png', 'mutation.png', 'seek.css']) {
      assert.ok(requests.includes('/on/' + url), 'asset-enabled playback fetched ' + url);
    }
  } finally {
    await fixture.close();
  }
});

test('recording playback recovers once per keyframe during forward clock updates', { skip: !chrome }, async () => {
  const url = new URL('../extension/ui/recording-player.html', import.meta.url).href;
  const fixture = await openFixture('recording-player.html', url);
  async function play() {
    const { STREAM, createPlayer } = FsbRecordingPlayerKit;
    const identity = { streamSessionId: 'recovery', snapshotId: 1 };
    const recording = [{ t: 0, type: STREAM.SNAPSHOT, payload: {
      ...identity, html: '<main></main>', nodeIds: ['current']
    } }];
    for (const t of [100, 200, 300]) {
      recording.push({ t, type: STREAM.MUTATIONS, payload: {
        ...identity, mutations: [
          ...['one', 'two', 'three'].map(nid => ({ op: 'text', nid, text: '' })),
          { op: 'text', nid: 'current', text: String(t) }
        ]
      } });
    }
    const container = document.body.appendChild(document.createElement('div'));
    const player = createPlayer({ container, recording });
    let loads = 0;
    player.on('loaded', () => loads++);
    try {
      for (const t of [0, 100, 200, 300]) await player.seek(t);
      return { loads, text: container.querySelector('iframe').contentDocument.body.textContent };
    } finally {
      player.destroy();
    }
  }
  try {
    assert.deepEqual(await evaluate(fixture.ws, '(' + play + ')()'), { loads: 2, text: '300' });
  } finally {
    await fixture.close();
  }
});

// Serves the extension's UI files over HTTP so the player page runs with real
// IndexedDB. `route` can answer a request first by returning true.
async function serveExtensionUi(t, route = () => false) {
  const server = createServer((req, res) => {
    const { pathname } = new URL(req.url, 'http://localhost');
    if (route(pathname, res)) return;
    if (/^\/(?:ui|shared|utils|dist\/ui)\/[\w.-]+\.(?:js|css|html)$/.test(pathname)) {
      const file = new URL('../extension' + pathname, import.meta.url);
      if (existsSync(file)) {
        res.setHeader('Content-Type', pathname.endsWith('.js') ? 'text/javascript' : pathname.endsWith('.css') ? 'text/css' : 'text/html');
        res.end(readFileSync(file));
        return;
      }
    }
    res.writeHead(404).end();
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  return 'http://127.0.0.1:' + server.address().port;
}

test('recording playback advances while a stylesheet is pending, failed, or superseded', { skip: !chrome }, async t => {
  const sheets = new Map();
  const origin = await serveExtensionUi(t, (pathname, res) => {
    if (!pathname.startsWith('/held-')) return false;
    sheets.set(pathname, res);
    return true;
  });
  const url = origin + '/ui/recording-player.html?session=held';
  const fixture = await openFixture('recording-player', url);
  const read = expression => evaluate(fixture.ws, expression);
  async function until(expression) {
    for (let i = 0; i < 120; i++) {
      if (await read(expression)) return;
      await sleep(50);
    }
    assert.fail('Timed out waiting for ' + expression);
  }
  async function seed() {
    const store = FsbPageRecordingStore;
    await store.createRecording({ id: 'asset', historySessionId: 'held', startedAt: 0 });
    await store.upsertTrack('asset', { trackId: 'A', startedAt: 0 });
    const events = [];
    const { SNAPSHOT, MUTATIONS, SCROLL } = FsbRecordingPlayerKit.STREAM;
    for (let i = 0; i < 4; i++) {
      const base = { streamSessionId: 'A', snapshotId: i + 1 };
      events.push({ t: i * 10000, type: SNAPSHOT, payload: {
        ...base, viewportWidth: 800, viewportHeight: 500, nodeIds: ['target'],
        html: '<main style="height:3000px">Snapshot ' + i + '</main>',
        stylesheets: i ? [location.origin + '/held-' + i + '.css'] : []
      } });
      events.push({ t: i * 10000 + 300, type: MUTATIONS, payload: {
        ...base, mutations: [{ op: 'text', nid: 'target', text: 'Updated ' + i }]
      } });
      events.push({ t: i * 10000 + 400, type: SCROLL, payload: { ...base, scrollX: 0, scrollY: 75 } });
    }
    events.push({ t: 40000, type: SCROLL, payload: { streamSessionId: 'A', snapshotId: 4, scrollY: 75 } });
    await store.appendChunks('asset', [{ trackId: 'A', seq: 0, segment: 0, keyframe: true, events }]);
    await store.finishRecording('asset', 40000);
    localStorage.setItem('fsb-player-speed', '1');
  }
  try {
    await read('(' + seed + ')()');
    await cdp(fixture.ws, 'Page.reload');
    await until('document.querySelector("#rpPlay")?.disabled === false');
    await read(`window.scrub = ms => { rpScrub.value = ms; rpScrub.dispatchEvent(new Event('input')); };
      window.mirror = () => document.querySelector('.rp-track:not([hidden]) iframe').contentDocument;`);
    for (const i of [1, 2, 3]) {
      await read('scrub(' + (i * 10000) + '); rpPlay.click()');
      await until(`mirror()?.body?.textContent === 'Updated ${i}' && mirror().defaultView.scrollY === 75 &&
        Number(rpScrub.value) > ${i * 10000 + 400}`);
      await read('rpPlay.click()');
      assert.equal(await read("getComputedStyle(document.querySelector('.rp-track')).visibility"), 'visible');
      const sheet = sheets.get('/held-' + i + '.css');
      assert.ok(sheet, 'the recorded stylesheet was requested');
      if (i === 3) {
        await read('scrub(0)');
        await until("mirror()?.body?.textContent === 'Snapshot 0'");
      }
      sheet.writeHead(i === 2 ? 404 : 200, { 'Content-Type': 'text/css' }).end('main { color: rgb(9, 8, 7) }');
      await until("mirror()?.readyState === 'complete'");
      if (i === 3) {
        assert.equal(await read('rpScrub.value'), '0');
        assert.equal(await read('mirror().body.textContent'), 'Snapshot 0');
      } else {
        assert.equal(await read('mirror().body.textContent'), 'Updated ' + i);
        assert.equal(await read('mirror().defaultView.scrollY'), 75);
        if (i === 1) await until("mirror().defaultView.getComputedStyle(mirror().querySelector('main')).color === 'rgb(9, 8, 7)'");
      }
    }
  } finally {
    for (const response of sheets.values()) if (!response.writableEnded) response.end();
    await fixture.close();
  }
});

// Real IndexedDB: two keyframes that repeat a 100 KB stylesheet and all but one
// line of 300 KB of markup keep those strings in the parts store, once each,
// and play back whole. A database an older build left at version 2 still plays.
test('recording playback reads keyframes from the parts store, and recordings stored before it', { skip: !chrome }, async t => {
  const origin = await serveExtensionUi(t, (pathname, res) => {
    if (pathname !== '/blank') return false;
    res.setHeader('Content-Type', 'text/html');
    res.end('<main></main>');
    return true;
  });
  const fixture = await openFixture('recording-player', origin + '/ui/recording-player.html?session=parts');
  const read = expression => evaluate(fixture.ws, expression);
  async function until(expression) {
    for (let i = 0; i < 120; i++) {
      // A navigation can take the page's context away between two checks.
      if (await read(expression).catch(() => false)) return;
      await sleep(50);
    }
    assert.fail('Timed out waiting for ' + expression);
  }
  async function playerReady(session) {
    await until(`new URLSearchParams(location.search).get('session') === '${session}' &&
      document.querySelector('#rpPlay')?.disabled === false`);
    await read(`window.scrub = ms => { rpScrub.value = ms; rpScrub.dispatchEvent(new Event('input')); };
      window.mirror = () => document.querySelector('.rp-track:not([hidden]) iframe')?.contentDocument;`);
  }
  // Two batches, one keyframe each, the way the recorder sends them.
  async function seed() {
    const store = FsbPageRecordingStore;
    const { SNAPSHOT, MUTATIONS, SCROLL } = FsbRecordingPlayerKit.STREAM;
    let css = '';
    for (let i = 0; css.length < 100000; i++) css += '.rule-' + i + ' { margin: ' + (i % 17) + 'px }\n';
    css += 'main { color: rgb(9, 8, 7) }';
    let rows = '';
    for (let i = 0; rows.length < 300000; i++) rows += 'Row ' + i + ' of the recorded page\n';
    const fillers = [rows, rows.replace('Row 5000 ', 'Row 5000 (edited) ')];
    await store.createRecording({ id: 'parts', historySessionId: 'parts', startedAt: 0 });
    await store.upsertTrack('parts', { trackId: 'A', startedAt: 0 });
    const raw = [];
    const bytes = [];
    for (const i of [0, 1]) {
      const base = { streamSessionId: 'A', snapshotId: i + 1 };
      const events = [
        { t: i * 10000, type: SNAPSHOT, payload: {
          ...base, viewportWidth: 800, viewportHeight: 500, nodeIds: ['target', 'filler', 'end'],
          html: '<main>Keyframe ' + i + '</main><pre hidden>' + fillers[i] + '</pre><b>End ' + i + '</b>',
          styleSources: [{ sourceId: 'sheet', scope: { kind: 'document' }, order: 0, cssText: css }]
        } },
        { t: i * 10000 + 300, type: MUTATIONS, payload: {
          ...base, mutations: [{ op: 'text', nid: 'target', text: 'Updated ' + i }]
        } }
      ];
      if (i) events.push({ t: 20000, type: SCROLL, payload: { ...base, scrollX: 0, scrollY: 0 } });
      raw.push(JSON.stringify(events).length);
      const result = await store.appendChunks('parts', [{ trackId: 'A', segment: 0, seq: i, keyframe: true, events }]);
      bytes.push(result.bytes);
    }
    await store.finishRecording('parts', 20000);
    localStorage.setItem('fsb-player-speed', '1');
    return { raw, bytes, fillers: fillers.map(text => text.length) };
  }
  // Reads the rows as stored, past the store's own code.
  async function stored() {
    const done = request => new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const db = await done(indexedDB.open('fsb-page-recordings'));
    try {
      const names = ['recordings', 'chunks', 'parts'];
      const tx = db.transaction(names, 'readonly');
      const [recordings, chunks, parts] = await Promise.all(names.map(name => done(tx.objectStore(name).getAll())));
      const ids = value => Array.isArray(value?.$fsbParts) ? value.$fsbParts : null;
      return {
        version: db.version,
        recordings: recordings.map(row => ({ id: row.id, bytes: row.bytes, rawBytes: row.rawBytes ?? null })),
        chunks: chunks.map(row => {
          const payload = row.events[0].payload;
          return { enc: row.enc ?? null, html: ids(payload.html), htmlType: typeof payload.html,
            css: ids(payload.styleSources?.[0]?.cssText) };
        }),
        parts: parts.map(part => part.id)
      };
    } finally {
      db.close();
    }
  }
  // What an older build left behind: the version 2 stores and one recording
  // whose rows hold their strings whole.
  async function legacy(stream) {
    const done = request => new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const request = indexedDB.open('fsb-page-recordings', 2);
    request.onupgradeneeded = () => {
      const db = request.result;
      const recordings = db.createObjectStore('recordings', { keyPath: 'id' });
      recordings.createIndex('byHistorySessionId', 'historySessionId');
      recordings.createIndex('byCorrelation', 'correlation');
      recordings.createIndex('byStatus', 'status');
      recordings.createIndex('byEndedAt', 'endedAt');
      const chunks = db.createObjectStore('chunks', { keyPath: ['recordingId', 'trackId', 'segment', 'seq'] });
      chunks.createIndex('byRecording', 'recordingId');
      chunks.createIndex('byKeyframe', ['recordingId', 'trackId', 'keyframeAt']);
      db.createObjectStore('markers', { keyPath: ['recordingId', 't', 'mid'] }).createIndex('byRecording', 'recordingId');
      db.createObjectStore('meta', { keyPath: 'key' });
      db.createObjectStore('posters');
    };
    const db = await done(request);
    const filler = 'A line from an older build\n'.repeat(600);
    const base = { streamSessionId: 'L', snapshotId: 1 };
    const events = [
      { t: 0, type: stream.SNAPSHOT, payload: {
        ...base, viewportWidth: 800, viewportHeight: 500, nodeIds: ['target', 'filler'],
        html: '<main>Legacy page</main><pre hidden>' + filler + '</pre>'
      } },
      { t: 300, type: stream.MUTATIONS, payload: { ...base, mutations: [{ op: 'text', nid: 'target', text: 'Legacy updated' }] } },
      { t: 5000, type: stream.SCROLL, payload: { ...base, scrollX: 0, scrollY: 0 } }
    ];
    const bytes = JSON.stringify(events).length;
    const tx = db.transaction(['recordings', 'chunks', 'meta'], 'readwrite');
    tx.objectStore('recordings').put({
      id: 'legacy', correlation: '', driver: 'mcp', agentId: null, recordingRunId: null, historySessionId: 'legacy',
      status: 'finished', truncated: false, startedAt: 0, endedAt: 5000, updatedAt: 5000, bytes, chunkCount: 1,
      markerCount: 0, posterFrameKey: ['legacy', 'A', 0, 0],
      tracks: { A: { trackId: 'A', tabId: null, logicalTab: null, startedAt: 0, endedAt: 5000, segments: 0 } }
    });
    tx.objectStore('chunks').put({
      recordingId: 'legacy', trackId: 'A', segment: 0, seq: 0, t0: 0, t1: 5000, keyframe: true, keyframeAt: 0, bytes, events
    });
    tx.objectStore('meta').put({ key: 'totalBytes', value: bytes });
    await new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
    db.close();
    return { bytes, filler: filler.length };
  }
  try {
    const seeded = await read('(' + seed + ')()');
    const before = await read('(' + stored + ')()');
    assert.equal(before.version, 3);
    assert.deepEqual(before.recordings, [{ id: 'parts', bytes: seeded.bytes[1], rawBytes: seeded.raw[0] + seeded.raw[1] }]);
    assert.deepEqual(before.chunks.map(chunk => chunk.enc), [1, 1]);
    for (const chunk of before.chunks) {
      assert.ok(chunk.html?.length > 1 && chunk.css?.length > 1, 'the markup and the stylesheet are stored as parts');
    }
    assert.deepEqual(before.chunks[1].css, before.chunks[0].css, 'the second keyframe names the stylesheet parts the first stored');
    const named = new Set(before.chunks.flatMap(chunk => chunk.html.concat(chunk.css)));
    assert.deepEqual(before.parts.slice().sort(), [...named].sort(), 'every part a keyframe names is stored, once');
    assert.ok(seeded.bytes[1] - seeded.bytes[0] < seeded.raw[1] / 5, 'the second keyframe is charged for what it adds');

    await cdp(fixture.ws, 'Page.reload');
    await playerReady('parts');
    for (const i of [0, 1]) {
      await read('scrub(' + i * 10000 + '); rpPlay.click()');
      await until(`mirror()?.querySelector('main')?.textContent === 'Updated ${i}' && Number(rpScrub.value) > ${i * 10000 + 300}`);
      await read('rpPlay.click()');
      const view = await read(`(() => {
        const doc = mirror();
        const text = doc.querySelector('pre').textContent;
        return { color: doc.defaultView.getComputedStyle(doc.querySelector('main')).color, length: text.length,
          edited: text.includes('Row 5000 (edited) '), end: doc.querySelector('b').textContent };
      })()`);
      assert.deepEqual(view, { color: 'rgb(9, 8, 7)', length: seeded.fillers[i], edited: i === 1, end: 'End ' + i });
    }

    await read("FsbPageRecordingStore.deleteRecordings(['parts']).then(() => true)");
    const after = await read('(' + stored + ')()');
    assert.deepEqual([after.recordings.length, after.chunks.length, after.parts.length], [0, 0, 0],
      'deleting the recording removed its parts');

    const stream = await read('FsbRecordingPlayerKit.STREAM');
    // The store closes its own connection when the database is deleted.
    await read(`new Promise((resolve, reject) => {
      const request = indexedDB.deleteDatabase('fsb-page-recordings');
      request.onsuccess = () => resolve(true);
      request.onerror = () => reject(request.error);
    })`);
    await cdp(fixture.ws, 'Page.navigate', { url: origin + '/blank' });
    await until("location.pathname === '/blank' && document.readyState === 'complete'");
    const old = await read('(' + legacy + ')(' + JSON.stringify(stream) + ')');
    await cdp(fixture.ws, 'Page.navigate', { url: origin + '/ui/recording-player.html?session=legacy' });
    await playerReady('legacy');
    await read('scrub(0)');
    await until("mirror()?.querySelector('main')?.textContent === 'Legacy page'");
    await read('rpPlay.click()');
    await until("mirror()?.querySelector('main')?.textContent === 'Legacy updated' && Number(rpScrub.value) > 300");
    await read('rpPlay.click()');
    assert.equal(await read("mirror().querySelector('pre').textContent.length"), old.filler);
    const upgraded = await read('(' + stored + ')()');
    assert.deepEqual(upgraded, {
      version: 3,
      recordings: [{ id: 'legacy', bytes: old.bytes, rawBytes: null }],
      chunks: [{ enc: null, html: null, htmlType: 'string', css: null }],
      parts: []
    });
  } finally {
    await fixture.close();
  }
});

// Runs the extension's CDP text path against the fixture tab: the injected
// target lookup goes through Runtime.evaluate, Input commands over the socket.
function loadCdpTextInsertion(ws, edit = source => source) {
  const background = readFileSync(new URL('../extension/background.js', import.meta.url), 'utf8');
  const start = background.indexOf('async function prepareCdpTextTarget(');
  const end = background.indexOf('\nasync function handleCDPInsertTextUnlocked', start);
  const input = [];
  const dispatch = vm.runInNewContext(`${edit(background.slice(start, end))}\ndispatchCdpTextInsertion`, {
    chrome: {
      tabs: { get: async () => ({ active: true, windowId: 1 }) },
      windows: { get: async () => ({ focused: true, state: 'normal' }) },
      // allFrames: the fixture's frames are same-origin, so each runs the function in its own window.
      scripting: { executeScript: async ({ target, func, args = [] }) => {
        const call = `(${func})(${args.map(arg => JSON.stringify(arg)).join(', ')})`;
        if (!target.allFrames) return [{ result: await evaluate(ws, call) }];
        return JSON.parse(await evaluate(ws, `JSON.stringify([window, ...Array.from(window)].map(frame => frame.eval(${JSON.stringify(call)})))`))
          .map(result => ({ result }));
      } },
      debugger: { sendCommand: (_target, method, params) => { input.push(method); return cdp(ws, method, params); } }
    },
    navigator: { platform: process.platform === 'darwin' ? 'MacIntel' : 'Linux x86_64', userAgent: '' },
    setTimeout, clearTimeout
  });
  return { dispatch, input };
}

test('Chrome fixture inserts multiline Draft text once and dispatches one click',
  { skip: !chrome }, async () => {
    const { ws, close } = await openFixture('browser-editing-actions.html');
    try {
      let raw = 'pending';
      for (let i = 0; i < 150; i++) {
        raw = await evaluate(ws, 'document.querySelector("#result")?.textContent');
        if (raw && raw !== 'pending') break;
        await sleep(200);
      }
      assert.notEqual(raw, 'pending', 'fixture completed within 30 seconds');
      const result = JSON.parse(raw);
      assert.equal(result.a.success, true);
      assert.equal(result.a.final_text, 'first\nsecond');
      assert.equal(result.b.success, true);
      assert.equal(result.b.final_text, 'first\nsecond\nthird');
      assert.equal(result.second, 'first\nsecond\nthird');
      assert.equal(result.c.success, false);
      assert.match(result.c.error, /single editable/);
      assert.equal(result.clickEvents, 1);
      assert.equal(result.d.outcome, 'unknown');
      assert.equal(result.d.mayHaveExecuted, true);
    } finally {
      await close();
    }
  });

test('appending to an editor focused inside a nested frame lands at its end',
  { skip: !chrome }, async () => {
    const { ws, close } = await openFixture('nested-text-editor.html');
    try {
      const editorText = 'document.querySelector("#editor").contentDocument?.body?.textContent';
      for (let i = 0; i < 50 && await evaluate(ws, editorText) !== 'hello'; i++) await sleep(100);
      assert.equal(await evaluate(ws, `(() => {
        const doc = document.querySelector('#editor').contentDocument;
        doc.body.focus();
        const range = doc.createRange();
        range.setStart(doc.body.firstChild, 0);
        doc.getSelection().removeAllRanges();
        doc.getSelection().addRange(range);
        return document.activeElement.tagName;
      })()`), 'IFRAME');
      const { dispatch } = loadCdpTextInsertion(ws);
      const result = await dispatch(1, ' world', 'end', null);
      assert.equal(result.success, true);
      assert.equal(await evaluate(ws, editorText), 'hello world');
    } finally {
      await close();
    }
  });

test('text the autopilot was not given stays out of a password field, by selector, by caret and in a frame',
  { skip: !chrome }, async () => {
    const { ws, close } = await openFixture('nested-text-editor.html');
    try {
      const inFrame = 'document.querySelector("#editor").contentDocument';
      for (let i = 0; i < 50 && await evaluate(ws, `${inFrame}?.body?.textContent`) !== 'hello'; i++) await sleep(100);
      await evaluate(ws, `(() => {
        document.body.insertAdjacentHTML('beforeend', '<input id="pw" type="password"><input id="dots" style="-webkit-text-security: disc"><input id="name">');
        ${inFrame}.body.insertAdjacentHTML('beforeend', '<input id="pw" type="password">');
      })()`);
      const { dispatch, input } = loadCdpTextInsertion(ws);
      const marked = { refuseSecret: true };
      const values = () => evaluate(ws, `['#pw', '#dots', '#name'].map(css => document.querySelector(css).value).join('|') + '|' + ${inFrame}.querySelector('#pw').value`);
      for (const css of ['#pw', '#dots']) {
        assert.equal((await dispatch(1, 'admin', 'end', css, marked)).code, 'SECRET_NOT_GIVEN', css);
        assert.equal(await evaluate(ws, 'document.activeElement.tagName'), 'BODY', 'and the field did not get the focus');
        await evaluate(ws, `document.querySelector('${css}').focus()`);
        assert.equal((await dispatch(1, 'admin', 'caret', null, marked)).code, 'SECRET_NOT_GIVEN', css + ' focused');
        await evaluate(ws, 'document.activeElement.blur()');
      }
      await evaluate(ws, `${inFrame}.querySelector('#pw').focus()`);
      assert.equal(await evaluate(ws, 'document.activeElement.tagName'), 'IFRAME');
      for (const position of ['caret', 'end', 'replace_all']) {
        assert.equal((await dispatch(1, 'admin', position, null, marked)).code, 'SECRET_NOT_GIVEN', 'in a frame, ' + position);
      }
      assert.deepEqual([await values(), input], ['|||', []], 'nothing was typed');
      // The frame keeps its password field as its active element, and the focus is elsewhere.
      assert.equal((await dispatch(1, 'Ada', 'caret', '#name', marked)).success, true);
      assert.equal((await dispatch(1, ' L', 'caret', null, marked)).success, true);
      await evaluate(ws, `${inFrame}.body.focus()`);
      assert.equal((await dispatch(1, 'x', 'caret', null, marked)).success, true, 'an editor in a frame still takes text');
      assert.equal((await dispatch(1, 'Tulip-42', 'end', '#pw', {})).success, true, 'unmarked text goes in');
      assert.equal(await values(), 'Tulip-42||Ada L|');
    } finally {
      await close();
    }
  });

test('appending to a code editor moves its own cursor to the end',
  { skip: !chrome }, async () => {
    const { ws, close } = await openFixture('code-editor.html');
    try {
      const editorText = 'document.getElementById("view").textContent';
      for (let i = 0; i < 50 && await evaluate(ws, editorText) !== 'hello'; i++) await sleep(100);
      await evaluate(ws, 'document.getElementById("input").focus()');
      const { dispatch, input } = loadCdpTextInsertion(ws);
      const result = await dispatch(1, ' world', 'end', null, { editorOwnsCaret: true });
      assert.equal(result.success, true, result.error);
      assert.equal(await evaluate(ws, editorText), 'hello world');
      assert.equal(input.filter(method => method === 'Input.insertText').length, 1);
    } finally {
      await close();
    }
  });

test('an EditContext editor with no text field takes appends and replacements',
  { skip: !chrome }, async () => {
    const { ws, close } = await openFixture('edit-context-editor.html');
    try {
      const editorText = 'document.getElementById("editor").textContent';
      for (let i = 0; i < 50 && await evaluate(ws, editorText) !== 'hello'; i++) await sleep(100);
      await evaluate(ws, 'document.getElementById("editor").focus()');
      const { dispatch } = loadCdpTextInsertion(ws);
      const appended = await dispatch(1, ' world', 'end', null, { editorOwnsCaret: true });
      assert.equal(appended.success, true, appended.error);
      assert.equal(await evaluate(ws, editorText), 'hello world');
      const replaced = await dispatch(1, 'new', 'replace_all', null, { editorOwnsCaret: true });
      assert.equal(replaced.success, true, replaced.error);
      assert.equal(await evaluate(ws, editorText), 'new');
    } finally {
      await close();
    }
  });

test('typing into a field inside a shadow root lands the text',
  { skip: !chrome }, async () => {
    const { ws, close } = await openFixture('shadow-text-field.html');
    try {
      let raw = 'pending';
      for (let i = 0; i < 100; i++) {
        raw = await evaluate(ws, 'document.querySelector("#result")?.textContent');
        if (raw && raw !== 'pending') break;
        await sleep(100);
      }
      assert.notEqual(raw, 'pending', 'fixture completed within 10 seconds');
      const { result, value } = JSON.parse(raw);
      assert.equal(result.success, true, result.error);
      assert.equal(value, 'typed');
    } finally {
      await close();
    }
  });

test('appending to a field focused inside a shadow root lands at its end',
  { skip: !chrome }, async () => {
    const { ws, close } = await openFixture('shadow-text-field.html');
    try {
      for (let i = 0; i < 100 && await evaluate(ws, 'document.querySelector("#result")?.textContent') === 'pending'; i++) {
        await sleep(100);
      }
      const inner = 'document.querySelector("shadow-field").shadowRoot.querySelector("#inner")';
      assert.equal(await evaluate(ws, `(() => {
        const input = ${inner};
        input.value = 'hello';
        input.focus();
        input.setSelectionRange(0, 0);
        return document.activeElement.tagName;
      })()`), 'SHADOW-FIELD');
      const { dispatch } = loadCdpTextInsertion(ws);
      const result = await dispatch(1, ' world', 'end', null);
      assert.equal(result.success, true, result.error);
      assert.equal(await evaluate(ws, `${inner}.value`), 'hello world');
    } finally {
      await close();
    }
  });

// Loads the real selector, readiness, and typing modules, so nothing in the
// shadow-root path is stubbed except the chrome.dom API itself.
async function shadowComponentResults(ws) {
  let raw = 'pending';
  for (let i = 0; i < 100; i++) {
    raw = await evaluate(ws, 'document.querySelector("#result")?.textContent');
    if (raw && raw !== 'pending') break;
    await sleep(100);
  }
  assert.notEqual(raw, 'pending', 'fixture completed within 10 seconds');
  assert.doesNotMatch(raw, /^ERROR/);
  return JSON.parse(raw);
}

test('typing reaches fields inside web components through the real readiness checks',
  { skip: !chrome }, async () => {
    const { ws, close } = await openFixture('shadow-components.html');
    try {
      const results = await shadowComponentResults(ws);
      for (const selector of ['open-field >>> #inner', 'closed-field >>> #inner', 'open-field', 'closed-field',
        'editor-field >>> #inner', 'editor-field']) {
        const { success, error, value, expected } = results[selector];
        assert.equal(success, true, `${selector}: ${error}`);
        assert.equal(value, expected, selector);
      }
    } finally {
      await close();
    }
  });

test('appending to a field focused inside a closed shadow root lands at its end',
  { skip: !chrome }, async () => {
    const { ws, close } = await openFixture('shadow-components.html');
    try {
      await shadowComponentResults(ws);
      assert.equal(await evaluate(ws, `(() => {
        const input = innerField('closed-field');
        input.value = 'hello';
        input.focus();
        input.setSelectionRange(0, 0);
        return document.activeElement.tagName;
      })()`), 'CLOSED-FIELD');
      const { dispatch } = loadCdpTextInsertion(ws);
      const result = await dispatch(1, ' world', 'end', null);
      assert.equal(result.success, true, result.error);
      assert.equal(await evaluate(ws, 'innerField("closed-field").value'), 'hello world');
    } finally {
      await close();
    }
  });

test('CDP insertion accepts a shadow-piercing selector or the component itself',
  { skip: !chrome }, async () => {
    const { ws, close } = await openFixture('shadow-components.html');
    try {
      await shadowComponentResults(ws);
      await evaluate(ws, 'innerField("open-field").value = "open"; innerField("closed-field").value = "closed"; true');
      const { dispatch } = loadCdpTextInsertion(ws);
      const pierced = await dispatch(1, '!', 'end', 'closed-field >>> #inner');
      assert.equal(pierced.success, true, pierced.error);
      assert.equal(await evaluate(ws, 'innerField("closed-field").value'), 'closed!');
      const host = await dispatch(1, '?', 'end', 'open-field');
      assert.equal(host.success, true, host.error);
      assert.equal(await evaluate(ws, 'innerField("open-field").value'), 'open?');
    } finally {
      await close();
    }
  });

test('a hung page gets no CDP text once its target lookup times out',
  { skip: !chrome }, async () => {
    const { ws, close } = await openFixture('nested-text-editor.html');
    try {
      const { dispatch, input } = loadCdpTextInsertion(ws, source => source.replaceAll('6000', '300'));
      await evaluate(ws, 'setTimeout(() => { const until = Date.now() + 1500; while (Date.now() < until) {} }, 0); true');
      await sleep(100);
      const result = await dispatch(1, ' late', 'end', '#draft');
      assert.equal(result.success, false);
      assert.equal(result.errorCode, 'PAGE_UNRESPONSIVE');
      // Queued behind the late lookup, so this runs after the page recovers.
      assert.equal(await evaluate(ws, 'document.querySelector("#draft").value + "|" + document.activeElement.tagName'),
        'kept|BODY');
      assert.deepEqual(input, []);
    } finally {
      await close();
    }
  });

test('Enter/Tab consumption, empty rich text, and refused editor CDP preserve truthful results',
  { skip: !chrome }, async () => {
    const { ws, close } = await openFixture('editing-regressions.html');
    try {
      const results = await evaluate(ws, `(async () => {
        const out = {};
        for (const id of ['enter-clear', 'enter-remove']) {
          const element = document.getElementById(id);
          let submissions = 0;
          element.addEventListener('keydown', event => {
            if (event.key === 'Enter') {
              submissions++;
              if (id === 'enter-remove') element.remove(); else element.value = '';
            }
          });
          out[id] = { result: await FSB.tools.type({selector:'#'+id,text:'message',pressEnter:true}), submissions };
        }
        let tabs = 0;
        document.querySelector('#recipient').addEventListener('keydown', event => {
          if (event.key === 'Tab') { tabs++; event.target.value = ''; }
        });
        out.recipient = { result: await FSB.tools.type({selector:'#recipient',text:'a@example.com'}), tabs };
        out.empty = await FSB.tools.type({selector:'#empty',text:'hello',clear_first:false});
        out.multiline = await FSB.tools.type({selector:'#multiline',text:'\\nthird',clear_first:false});
        let cdpRequests = 0, inputEvents = 0;
        FSB.detectCodeEditor = () => ({isCodeEditor:true,type:'ace'});
        window.chrome = Object.assign(window.chrome || {}, {runtime:{sendMessage(_request, callback) {
          if (_request.action === 'monacoEditorInsert') return callback({success:false,error:'No editor API found on page'});
          cdpRequests++; callback({success:false,code:'SCREENSHOT_DEBUGGER_BUSY',retryable:true});
        }}});
        document.querySelector('#code').addEventListener('input', event => {
          inputEvents++; document.querySelector('#model').textContent = event.target.value;
        });
        out.editor = { result: await FSB.tools.type({selector:'#code',text:'new code'}),
          model:document.querySelector('#model').textContent, inputEvents, cdpRequests };
        return out;
      })()`);
      for (const id of ['enter-clear', 'enter-remove']) {
        assert.equal(results[id].result.success, true, results[id].result.error);
        assert.equal(results[id].result.pressedEnter, true);
        assert.equal(results[id].submissions, 1);
        assert.notEqual(results[id].result.mayHaveExecuted, false);
      }
      assert.equal(results.recipient.result.success, true, results.recipient.result.error);
      assert.equal(results.recipient.tabs, 1);
      assert.equal(results.empty.success, true, results.empty.error);
      assert.equal(results.empty.final_text, 'hello');
      assert.equal(results.multiline.success, true, results.multiline.error);
      assert.equal(results.multiline.final_text, 'first\nsecond\nthird');
      assert.equal(results.editor.result.success, true, results.editor.result.error);
      assert.equal(results.editor.model, 'new code');
      assert.equal(results.editor.inputEvents, 1);
      assert.equal(results.editor.cdpRequests, 1);
    } finally { await close(); }
  });

// The page's keyboard requests run through the shipped KeyboardEmulator, whose
// debugger commands go to this page, so the keys Chrome delivers are the
// emulator's own. Only a trusted Enter submits a plain form.
test('type_text tells a field that refused the text from one whose page reformatted it',
  { skip: !chrome }, async () => {
    const { ws, close } = await openFixture('editing-regressions.html');
    try {
      const results = await evaluate(ws, `(async () => {
        const out = {};
        const add = (id, type, rewrite) => {
          const field = Object.assign(document.createElement('input'), { id, type });
          if (rewrite) field.addEventListener('input', () => { field.value = rewrite(field.value); });
          document.body.appendChild(field);
        };
        add('date', 'date');
        add('phone', 'tel', value => { const d = value.replace(/\\D/g, ''); return '(' + d.slice(0, 3) + ') ' + d.slice(3, 6) + '-' + d.slice(6, 10); });
        add('plate', 'text', value => value.toUpperCase());
        add('short', 'text', value => value.slice(0, 5));
        const type = (selector, text) => FSB.tools.type({ selector, text });
        out.date = await type('#date', '12/25/2026');
        out.isoDate = await type('#date', '2026-12-25');
        out.lostDate = await type('#date', 'tomorrow');
        out.number = await type('#number', 'twelve');
        out.phone = await type('#phone', '5551234567');
        out.plate = await type('#plate', 'ab12 cde');
        out.email = await type('#email', '  ada@example.com ');
        out.short = await type('#short', 'hello world');
        return out;
      })()`);
      // Chrome's own date and number fields keep their value when the text does not fit them.
      for (const id of ['date', 'number']) {
        assert.equal(results[id].success, false, id);
        assert.equal(results[id].errorCode, 'TEXT_NOT_ENTERED', id);
        assert.equal(results[id].outcome, undefined, id);
        assert.equal(results[id].mayHaveExecuted, undefined, id);
        assert.equal(results[id].actualValue, '', id);
      }
      assert.equal(results.isoDate.success, true, results.isoDate.error);
      assert.equal(results.isoDate.actualValue, '2026-12-25');
      assert.equal(results.isoDate.note, undefined);
      // The date it held is gone, so the field changed.
      assert.equal(results.lostDate.outcome, 'unknown');
      assert.equal(results.lostDate.mayHaveExecuted, true);
      assert.equal(results.lostDate.errorCode, undefined);
      for (const [id, held] of [['phone', '(555) 123-4567'], ['plate', 'AB12 CDE'], ['email', 'ada@example.com']]) {
        assert.equal(results[id].success, true, results[id].error);
        assert.equal(results[id].actualValue, held, id);
        assert.match(results[id].note, /reformatted/, id);
      }
      assert.equal(results.short.success, false);
      assert.equal(results.short.outcome, 'unknown');
      assert.equal(results.short.actualValue, 'hello');
    } finally { await close(); }
  });

// A mask that regroups typed digits, or a field that keeps digits only, can
// leave another date or another number than the one asked for. Enter must
// not follow such text.
test('type_text keeps a regrouped date and a joined number an unknown outcome, and sends no Enter after them',
  { skip: !chrome }, async () => {
    const { ws, close } = await openFixture('editing-regressions.html');
    try {
      const results = await evaluate(ws, `(async () => {
        const out = {};
        const enters = {};
        const add = (id, rewrite) => {
          const field = Object.assign(document.createElement('input'), { id, type: 'text' });
          field.addEventListener('input', () => { field.value = rewrite(field.value); });
          field.addEventListener('keydown', event => { if (event.key === 'Enter') enters[id] = (enters[id] || 0) + 1; });
          document.body.appendChild(field);
        };
        // Digits only, with a slash put back after the second and the fourth.
        add('dob', value => { const d = value.replace(/\\D/g, '').slice(0, 8); return [d.slice(0, 2), d.slice(2, 4), d.slice(4)].filter(Boolean).join('/'); });
        add('expiry', value => { const d = value.replace(/\\D/g, '').slice(0, 4); return d.length > 2 ? d.slice(0, 2) + '/' + d.slice(2) : d; });
        add('digits', value => value.replace(/\\D/g, ''));
        add('phone', value => { const d = value.replace(/\\D/g, ''); return '(' + d.slice(0, 3) + ') ' + d.slice(3, 6) + '-' + d.slice(6, 10); });
        const type = async (id, text) => {
          const before = enters[id] || 0;
          const result = await FSB.tools.type({ selector: '#' + id, text, pressEnter: true });
          return { success: result.success, outcome: result.outcome, mayHaveExecuted: result.mayHaveExecuted, errorCode: result.errorCode,
            actualValue: result.actualValue, note: result.note, error: result.error, enters: (enters[id] || 0) - before };
        };
        // Each call waits several seconds in a real page, so the wider list
        // of pairs lives in tests/text-editing-contract.test.js.
        out.unknown = [
          ['dob', '1/2/1990', '12/19/90'], ['expiry', '1/27', '12/7'],
          ['digits', '12/3', '123'], ['digits', '0,125', '0125']
        ];
        out.reformatted = [
          ['dob', '01021990', '01/02/1990'], ['digits', '555-123-4567', '5551234567'],
          ['phone', '555-123-4567', '(555) 123-4567']
        ];
        out.exact = [['dob', '01/02/1990']];
        for (const list of [out.unknown, out.reformatted, out.exact]) {
          for (const row of list) row.push(await type(row[0], row[1]));
        }
        return out;
      })()`);
      for (const [id, text, held, result] of results.unknown) {
        const about = `${id} given ${text}`;
        assert.equal(result.success, false, about);
        assert.equal(result.outcome, 'unknown', about);
        assert.equal(result.mayHaveExecuted, true, about);
        assert.equal(result.errorCode, undefined, about);
        assert.equal(result.actualValue, held, about);
        assert.equal(result.note, undefined, about);
        assert.equal(result.enters, 0, `no Enter after ${about}`);
      }
      for (const [id, text, held, result] of results.reformatted) {
        const about = `${id} given ${text}`;
        assert.equal(result.success, true, `${about}: ${result.error}`);
        assert.equal(result.actualValue, held, about);
        assert.match(result.note, /reformatted/, about);
        assert.equal(result.enters, 1, `Enter after ${about}`);
      }
      for (const [id, text, result] of results.exact) {
        const about = `${id} given ${text}`;
        assert.equal(result.success, true, `${about}: ${result.error}`);
        assert.equal(result.actualValue, text, about);
        assert.equal(result.note, undefined, about);
        assert.equal(result.enters, 1, `Enter after ${about}`);
      }
    } finally { await close(); }
  });

test('a recipient field whose page rewrote the address reports a chip only when the address left the field',
  { skip: !chrome }, async () => {
    const { ws, close } = await openFixture('editing-regressions.html');
    try {
      const results = await evaluate(ws, `(async () => {
        const out = {};
        // A recipient list as a mail page builds it. The page writes addresses in
        // small letters as they arrive; onTab is what it does on the Tab key.
        const make = (id, { onTab = null, earlierChip = false } = {}) => {
          const list = document.createElement('div');
          list.setAttribute('role', 'list');
          if (earlierChip) list.appendChild(Object.assign(document.createElement('span'), { textContent: 'Bob' })).setAttribute('data-hovercard-id', 'bob@example.com');
          const field = Object.assign(document.createElement('input'), { id, type: 'text' });
          field.setAttribute('aria-label', 'To recipients');
          field.addEventListener('input', () => { field.value = field.value.toLowerCase(); });
          field.addEventListener('keydown', event => { if (event.key === 'Tab' && onTab) onTab(field, list); });
          list.appendChild(field);
          document.body.appendChild(list);
        };
        const type = async (id, text) => {
          const result = await FSB.tools.type({ selector: '#' + id, text });
          return { success: result.success, actualValue: result.actualValue, note: result.note, method: result.method,
            error: result.error, value: document.getElementById(id).value };
        };
        // Each call waits about ten seconds in a real page; the other cases
        // are in tests/text-editing-contract.test.js.
        make('beside', { earlierChip: true });
        out.beside = await type('beside', 'Ada@Example.com');
        make('separated', { onTab: field => { field.value += ', '; } });
        out.separated = await type('separated', 'Ada@Example.com');
        make('chipped', { onTab: (field, list) => {
          list.insertBefore(document.createElement('span'), field).setAttribute('data-hovercard-id', field.value);
          field.value = '';
        } });
        out.chipped = await type('chipped', 'Ada@Example.com');
        return out;
      })()`);
      // The address is still loose text in the field: no chip is claimed,
      // not beside the chip of an earlier address and not after a separator.
      for (const [id, held] of [['beside', 'ada@example.com'], ['separated', 'ada@example.com, ']]) {
        assert.equal(results[id].success, true, `${id}: ${results[id].error}`);
        assert.equal(results[id].value, held, id);
        assert.equal(results[id].actualValue, held, id);
        assert.match(results[id].note, /reformatted/, id);
        assert.equal(results[id].method, undefined, id);
      }
      assert.deepEqual([results.chipped.success, results.chipped.method, results.chipped.note], [true, 'recipient_chip', 'recipient_chip_confirmed']);
    } finally { await close(); }
  });

test('a plain form submits on press_enter and on press_key Enter', { skip: !chrome }, async () => {
  const { ws, close } = await openFixture('enter-forms.html');
  const require = createRequire(import.meta.url);
  const emulatorPath = require.resolve('../extension/utils/keyboard-emulator.js');
  const previousChrome = globalThis.chrome;
  globalThis.chrome = { debugger: {
    async attach() {}, async detach() {},
    sendCommand: (_target, method, params) => cdp(ws, method, params)
  } };
  delete require.cache[emulatorPath];
  const emulator = new (require(emulatorPath).KeyboardEmulator)();
  const onBinding = async event => {
    const message = JSON.parse(event.data);
    if (message.method !== 'Runtime.bindingCalled' || message.params.name !== '__fsbKeyboard') return;
    const { id, request } = JSON.parse(message.params.payload);
    const result = request.action === 'keyboardDebuggerAction' && request.method === 'pressKey'
      ? await emulator.pressKey(1, request.key, request.modifiers || {})
      : { success: false, error: 'unexpected request' };
    await evaluate(ws, `__fsbKeyboardReply(${id}, ${JSON.stringify({ success: result.success, result, error: result.error })})`);
  };
  ws.addEventListener('message', onBinding);
  try {
    await cdp(ws, 'Runtime.addBinding', { name: '__fsbKeyboard' });
    const results = await evaluate(ws, `(async () => {
      const pending = new Map();
      let next = 0;
      window.__fsbKeyboardReply = (id, response) => { pending.get(id)(response); pending.delete(id); };
      const bridge = { runtime: { sendMessage: request => new Promise(resolve => {
        const id = ++next; pending.set(id, resolve); __fsbKeyboard(JSON.stringify({ id, request }));
      }) } };
      const settle = () => new Promise(resolve => setTimeout(resolve, 300));
      const out = {};
      window.chrome = Object.assign(window.chrome || {}, bridge);
      out.pressEnter = await FSB.tools.pressEnter({ selector: '#enter-field' });
      await settle();
      document.getElementById('key-field').focus();
      out.pressKey = await FSB.tools.keyPress({ key: 'Enter', useDebuggerAPI: true });
      await settle();
      // Without the debugger path, Enter is simulated and the form stays unsent.
      window.chrome = Object.assign(window.chrome, { runtime: {} });
      out.simulated = await FSB.tools.pressEnter({ selector: '#plain-field' });
      await settle();
      out.submits = { ...window.submits };
      return out;
    })()`);
    assert.equal(results.pressEnter.success, true, JSON.stringify(results.pressEnter));
    assert.equal(results.pressEnter.isInsideForm, true);
    assert.equal(results.pressEnter.warning, undefined);
    assert.equal(results.pressKey.success, true, JSON.stringify(results.pressKey));
    assert.equal(results.pressKey.method, 'debuggerAPI');
    assert.deepEqual(results.submits, { 'enter-form': 1, 'key-form': 1, 'plain-form': 0 });
    assert.equal(results.simulated.success, false);
    assert.equal(results.simulated.outcome, 'unknown');
    assert.match(results.simulated.warning, /simulated key event/);
  } finally {
    ws.removeEventListener('message', onBinding);
    globalThis.chrome = previousChrome;
    delete require.cache[emulatorPath];
    await close();
  }
});

test('with no trusted keys (Safari), Enter submits a form as the browser would', { skip: !chrome }, async () => {
  const { ws, close } = await openFixture('enter-forms-safari.html');
  try {
    const results = await evaluate(ws, `(async () => {
      // The service worker's answer in Safari, which has no chrome.debugger.
      const refusal = { success: false, code: 'capability_unavailable',
        error: 'capability_unavailable: chrome.debugger is not supported on this platform',
        result: { success: false, code: 'capability_unavailable', keyDownDispatched: false } };
      window.chrome = Object.assign(window.chrome || {}, { runtime: { sendMessage: async () => refusal } });
      const settle = () => new Promise(resolve => setTimeout(resolve, 300));
      const out = {};
      for (const id of ['button-field', 'single-field', 'double-user', 'cancel-field']) {
        out[id] = await FSB.tools.pressEnter({ selector: '#' + id });
        await settle();
      }
      out.submits = { ...window.submits };
      out.submitters = window.submitters.slice();
      return out;
    })()`);
    assert.deepEqual(results.submits, { 'button-form': 1, 'single-form': 1, 'double-form': 0, 'cancel-form': 0 });
    assert.deepEqual(results.submitters, ['button-go', null], 'the default button submits; a form without one submits itself');
    for (const id of ['button-field', 'single-field']) {
      assert.equal(results[id].success, true, JSON.stringify(results[id]));
      assert.equal(results[id].warning, undefined, id);
    }
    for (const id of ['double-user', 'cancel-field']) {
      assert.equal(results[id].success, false, id);
      assert.equal(results[id].outcome, 'unknown', id);
      assert.match(results[id].warning, /simulated key event/, id);
    }
  } finally {
    await close();
  }
});

test('shadow clicks pass real readiness and post-click failures never invite another click',
  { skip: !chrome }, async () => {
    const { ws, close } = await openFixture('shadow-components.html');
    try {
      await shadowComponentResults(ws);
      const results = await evaluate(ws, `(async () => {
        const out = {};
        for (const host of ['open-field', 'closed-field']) {
          const root = chrome.dom.openOrClosedShadowRoot(document.querySelector(host));
          const button = document.createElement('button'); button.id='click'; button.textContent='Expand';
          button.setAttribute('aria-expanded','false'); root.append(button);
          let clicks=0; button.addEventListener('click',()=>{clicks++;button.setAttribute('aria-expanded','true');});
          out[host]={result:await FSB.tools.click({selector:host+' >>> #click'}),clicks};
        }
        const button=document.createElement('button');button.id='obscured';button.textContent='Send';document.body.append(button);
        let clicks=0;button.addEventListener('click',()=>clicks++);
        const ready=FSB.smartEnsureReady;
        FSB.smartEnsureReady=async()=>({ready:false,failureReason:'obscured'});
        out.obscured={result:await FSB.tools.click({selector:'#obscured'}),clicks};
        const nativeClick=button.click;
        button.click=function(){nativeClick.call(this);throw new Error('after click');};
        out.afterClick={result:await FSB.tools.click({selector:'#obscured'}),clicks};
        FSB.smartEnsureReady=async element=>{element.remove();return {ready:true};};
        out.disconnected={result:await FSB.tools.click({selector:'#obscured'}),clicks};
        FSB.smartEnsureReady=ready;
        return out;
      })()`);
      for (const host of ['open-field', 'closed-field']) {
        assert.equal(results[host].result.success, true, results[host].result.error);
        assert.equal(results[host].clicks, 1);
      }
      assert.equal(results.obscured.result.success, true, results.obscured.result.error);
      assert.equal(results.obscured.clicks, 1);
      assert.equal(results.afterClick.result.outcome, 'unknown');
      assert.equal(results.afterClick.result.mayHaveExecuted, true);
      assert.equal(results.afterClick.clicks, 2);
      assert.equal(results.disconnected.result.success, false);
      assert.equal(results.disconnected.clicks, 2);
    } finally { await close(); }
  });

// GitHub-style CSP (script-src without 'unsafe-eval'): execute_js's page
// function is refused at compile time and says so, and the debugger path
// (background.js), driven over this test's own CDP socket, runs the code.
test('execute_js runs code on a strict-CSP page through the debugger', { skip: !chrome }, async t => {
  const server = createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html');
    res.setHeader('Content-Security-Policy', "script-src 'self'");
    res.end('<!doctype html><title>Strict page</title><p>Strict</p>');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const fixture = await openFixture('strict', `http://127.0.0.1:${server.address().port}/strict`);
  try {
    const refused = await evaluate(fixture.ws, `(${fsbRunGuardedPageScript})('return document.title', 'function')`);
    assert.equal(refused.blockedByPolicy, true, JSON.stringify(refused));
    assert.match(refused.error, /unsafe-eval/);

    const background = readFileSync(new URL('../extension/background.js', import.meta.url), 'utf8');
    const helperStart = background.indexOf('const EXECUTE_JS_DEBUGGER_TIMEOUT_MS');
    const helperEnd = background.indexOf('\n}\n', background.indexOf('async function evaluateExecuteJsWithDebugger(', helperStart)) + 3;
    const context = vm.createContext({
      chrome: { debugger: { sendCommand: (_target, method, params) => cdp(fixture.ws, method, params) } },
      FsbCdpLease: { run: (_tabId, operation) => operation() },
      FsbDebuggerSessions: { detach: async () => {} },
      attachFsbDebugger: async () => {}, fsbRunGuardedPageScript, blockedPageScriptResult,
      setTimeout, clearTimeout
    });
    context.globalThis = context;
    vm.runInContext(`${background.slice(helperStart, helperEnd)}\nthis.run = evaluateExecuteJsWithDebugger;`, context);
    const title = await context.run(1, 'return document.title');
    assert.equal(title.success, true, JSON.stringify(title));
    assert.equal(title.result, 'Strict page');
    assert.equal((await context.run(1, 'return { n: document.querySelectorAll("p").length }')).result, '{"n":1}');
    assert.match((await context.run(1, 'return 1 +')).error, /^SyntaxError/);
    assert.equal((await context.run(1, 'throw new Error("x")')).error, 'x');
  } finally {
    await fixture.close();
  }
});

// A plain selector or click text finds what sits inside an open shadow root
// once the page itself has no match; closed roots stay out of reach of both.
test('plain selectors and click text reach into open shadow roots',
  { skip: !chrome }, async () => {
    const { ws, close } = await openFixture('shadow-components.html');
    try {
      await shadowComponentResults(ws);
      const results = await evaluate(ws, `(async () => {
        const out = {};
        out.type = await FSB.tools.type({ selector: '#inner', text: 'plain', clear_first: true });
        out.typedInto = { open: innerField('open-field').value, closed: innerField('closed-field').value };
        const addButton = (host, id, label) => {
          const button = document.createElement('button');
          button.id = id; button.textContent = label; button.setAttribute('aria-expanded', 'false');
          button.clicks = 0;
          button.addEventListener('click', () => { button.clicks++; button.setAttribute('aria-expanded', 'true'); });
          chrome.dom.openOrClosedShadowRoot(document.querySelector(host)).append(button);
          return button;
        };
        const open = addButton('open-field', 'apply', 'Apply coupon');
        const closed = addButton('closed-field', 'secret', 'Closed action');
        out.byText = await FSB.tools.click({ text: 'Apply coupon' });
        out.textClicks = open.clicks;
        open.setAttribute('aria-expanded', 'false');
        out.bySelector = await FSB.tools.click({ selector: '#apply' });
        out.selectorClicks = open.clicks;
        out.closedText = await FSB.tools.click({ text: 'Closed action' });
        out.closedSelector = await FSB.tools.click({ selector: '#secret' });
        out.closedClicks = closed.clicks;
        return out;
      })()`);
      assert.equal(results.type.success, true, results.type.error);
      assert.equal(results.typedInto.open, 'plain', 'the first open root in page order');
      assert.notEqual(results.typedInto.closed, 'plain');
      assert.equal(results.byText.success, true, results.byText.error);
      assert.equal(results.textClicks, 1);
      assert.equal(results.bySelector.success, true, results.bySelector.error);
      assert.equal(results.selectorClicks, 2);
      assert.equal(results.closedText.success, false);
      assert.equal(results.closedSelector.success, false);
      assert.equal(results.closedClicks, 0);
    } finally { await close(); }
  });

// The real readiness checks scroll each target into view first. After that
// scroll an action keeps the node it found, looks a plain selector up again
// only when that node left the page, and never re-targets a snapshot ref.
test('actions keep their element after readiness scrolls the page, and refuse a ref whose node is gone',
  { skip: !chrome }, async () => {
    const { ws, close } = await openFixture('scroll-refetch.html');
    try {
      const results = await evaluate(ws, `(async () => {
        const out = {};
        const run = async (name, call) => {
          await resetPage();
          const result = await call();
          out[name] = { result, events: events.slice(), scrollY: Math.round(scrollY) };
        };
        await run('clickText', () => FSB.tools.click({ text: 'Load more results' }));
        await run('type', () => FSB.tools.type({ selector: '#name.fresh', text: 'Ada', clear_first: true }));
        out.type.value = document.getElementById('name').value;
        await run('select', () => FSB.tools.selectOption({ selector: '#size.fresh', value: 'm' }));
        out.select.value = document.getElementById('size').value;
        await run('check', () => FSB.tools.toggleCheckbox({ selector: '#agree.fresh', checked: true }));
        out.check.checked = document.getElementById('agree').checked;
        await run('focus', () => FSB.tools.focus({ selector: '#menu.fresh' }));
        out.focus.active = document.activeElement.id;
        await run('hover', () => FSB.tools.hover({ selector: '#menu.fresh' }));
        await run('rightClick', () => FSB.tools.rightClick({ selector: '#menu.fresh' }));
        await run('doubleClick', () => FSB.tools.doubleClick({ selector: '#menu.fresh' }));

        const ready = FSB.smartEnsureReady;
        try {
          // A re-render replaced the node while readiness ran: the same
          // selector finds its replacement, which gets the click.
          await run('replaced', () => {
            FSB.smartEnsureReady = async element => {
              const fresh = element.cloneNode(true);
              fresh.addEventListener('click', () => events.push('click:replacement'));
              element.replaceWith(fresh);
              return { ready: true, scrolled: true };
            };
            return FSB.tools.click({ selector: '#more' });
          });
          // A ref names one node. Its generated selector now finds the second
          // row, which must not get the click.
          await run('staleRef', () => {
            FSB.smartEnsureReady = async element => { element.remove(); return { ready: true, scrolled: true }; };
            return FSB.tools.click({ ref: 'e7', selector: '.row button' });
          });
          await run('staleRefType', () => FSB.tools.type({ ref: 'e8', selector: '#name', text: 'x' }));
          // The node under a select_option selector is no longer a select.
          await run('notSelect', () => {
            FSB.smartEnsureReady = async element => {
              const input = document.createElement('input'); input.id = element.id;
              element.replaceWith(input);
              return { ready: true, scrolled: true };
            };
            return FSB.tools.selectOption({ selector: '#size', value: 'm' });
          });
        } finally {
          FSB.smartEnsureReady = ready;
        }
        return out;
      })()`);

      const scrolledFor = ['clickText', 'type', 'select', 'check', 'focus', 'hover', 'rightClick', 'doubleClick'];
      for (const name of scrolledFor) {
        const { result, scrollY } = results[name];
        assert.equal(result.success, true, `${name}: ${result.error}`);
        assert.ok(scrollY > 1000, `${name}: readiness scrolled the target into view`);
      }
      assert.deepEqual(results.clickText.events, ['click:more']);
      assert.equal(results.clickText.result.scrolled, true);
      assert.equal(results.type.value, 'Ada');
      assert.equal(results.select.value, 'm');
      assert.equal(results.check.checked, true);
      assert.equal(results.focus.active, 'menu');
      assert.ok(results.hover.events.includes('mouseover:menu'), JSON.stringify(results.hover.events));
      assert.deepEqual(results.rightClick.events, ['contextmenu:menu']);
      assert.deepEqual(results.doubleClick.events, ['dblclick:menu']);

      assert.equal(results.replaced.result.success, true, results.replaced.result.error);
      assert.deepEqual(results.replaced.events, ['click:replacement']);

      assert.equal(results.staleRef.result.success, false);
      assert.match(results.staleRef.result.error, /ref "e7" no longer names a node on the page/);
      assert.deepEqual(results.staleRef.events, [], 'the other row was not clicked');
      assert.equal(results.staleRefType.result.success, false);
      assert.match(JSON.stringify(results.staleRefType.result), /ref \\"e8\\" no longer names a node on the page/);

      assert.equal(results.notSelect.result.success, false);
      assert.match(JSON.stringify(results.notSelect.result), /Select element not found with selector: #size/);
    } finally { await close(); }
  });

test('select_option takes an option by its value or by the text a person sees, and says what it could not find',
  { skip: !chrome }, async () => {
    const { ws, close } = await openFixture('scroll-refetch.html');
    try {
      const results = await evaluate(ws, `(async () => {
        const select = document.createElement('select');
        select.id = 'pick';
        select.innerHTML = '<option selected value="">Open this menu</option><option value="1">One</option>'
          + '<option value="2">Two</option><option value="3">  Three\\n  of them </option>'
          + '<option value="x" label="Four (label)">4</option><option value="two">Second</option><option>Five</option>'
          + '<option value="6">Six&nbsp;seats</option>';
        document.body.prepend(select);
        let changes = 0;
        select.addEventListener('change', () => { changes++; });
        const pick = async (params, from = 0) => {
          select.selectedIndex = from;
          changes = 0;
          const result = await FSB.tools.selectOption({ selector: '#pick', ...params });
          return { success: result.success, option: result.success ? { value: result.value, text: result.selected } : null, already: result.alreadyInState === true,
            error: result.error || null, index: select.selectedIndex, changes };
        };
        const long = document.createElement('select');
        long.id = 'long';
        for (let i = 1; i <= 25; i++) long.append(new Option('Item ' + i, 'item' + i));
        document.body.prepend(long);
        const out = {
          value: await pick({ value: '2' }), text: await pick({ value: 'Two' }), loose: await pick({ value: ' ONE  ' }),
          exact: await pick({ value: 'two' }), spaced: await pick({ value: 'Three of them' }), label: await pick({ value: 'four (LABEL)' }),
          bare: await pick({ value: 'five' }), empty: await pick({ value: '' }, 2),
          doubled: await pick({ value: 'Three  of  them' }), noBreak: await pick({ value: 'six seats' }),
          byText: await pick({ text: 'One' }), textIsNoValue: await pick({ text: '2' }),
          index: await pick({ index: 3 }), noIndex: await pick({ index: 9 }),
          none: await pick({ value: 'Nine' }, 1), already: await pick({ value: 'One' }, 1)
        };
        out.long = (await FSB.tools.selectOption({ selector: '#long', value: 'Item 99' })).error;
        out.longIndex = long.selectedIndex;
        return out;
      })()`);
      const picked = (name, index, value, text) => assert.deepEqual(results[name],
        { success: true, option: { value, text }, already: false, error: null, index, changes: 1 }, name);
      picked('value', 2, '2', 'Two');
      picked('text', 2, '2', 'Two');
      picked('loose', 1, '1', 'One');
      // An exact value comes before the same word in another case.
      picked('exact', 5, 'two', 'Second');
      picked('spaced', 3, '3', 'Three of them');
      picked('label', 4, 'x', '4');
      picked('bare', 6, 'Five', 'Five');
      picked('empty', 0, '', 'Open this menu');
      picked('doubled', 3, '3', 'Three of them');
      picked('noBreak', 7, '6', 'Six\u00a0seats');
      picked('byText', 1, '1', 'One');
      picked('index', 3, '3', 'Three of them');
      // Nothing matches: the select is as it was, and the answer lists what there is.
      const options = 'Options: "Open this menu" (value ""), "One" (value "1"), "Two" (value "2"), '
        + '"Three of them" (value "3"), "4" (value "x"), "Second" (value "two"), "Five", "Six\u00a0seats" (value "6").';
      const refused = (name, asked, index) => assert.deepEqual(results[name],
        { success: false, option: null, already: false, error: `No option matches ${asked}. ${options}`, index, changes: 0 }, name);
      refused('none', '"Nine"', 1);
      refused('textIsNoValue', '"2"', 0);
      refused('noIndex', 'index 9', 0);
      assert.deepEqual(results.already, { success: true, option: { value: '1', text: 'One' }, already: true, error: null, index: 1, changes: 0 });
      assert.match(results.long, /^No option matches "Item 99"\. Options: "Item 1" \(value "item1"\), .*"Item 20" \(value "item20"\), and 5 more\.$/);
      assert.equal(results.longIndex, 0);
    } finally { await close(); }
  });

test("FSB's overlays count neither as the page's elements nor as its changes", { skip: !chrome }, async () => {
  const dispatcher = readFileSync(new URL('../extension/ws/mcp-tool-dispatcher.js', import.meta.url), 'utf8');
  const cut = (from, to) => dispatcher.slice(dispatcher.indexOf(from), dispatcher.indexOf(to));
  const harvest = cut('function _fsbHarvestStartInPage(', '\n// Page-context harvest stop')
    + cut('function _fsbHarvestStopInPage(', '\n// Wait for DOM-stable');
  const { ws, close } = await openFixture('scroll-refetch.html');
  try {
    const result = await evaluate(ws, `(async () => {
      ${harvest}
      const count = () => FSB.captureActionState(null, 'click').elementCount;
      const overlay = (attributes) => {
        const host = document.createElement('div');
        for (const [name, value] of Object.entries(attributes)) host.setAttribute(name, value);
        host.innerHTML = '<span><b>FSB</b></span>';
        document.documentElement.append(host);
        return host;
      };
      const before = count();
      _fsbHarvestStartInPage(null, 't', Infinity, true);
      const hosts = [overlay({ id: 'fsb-action-glow-host', 'data-fsb-overlay': 'true' }), overlay({ 'data-fsb-overlay': 'vault-pill' }), overlay({ id: 'fsb-inspector-panel' })];
      hosts[0].style.top = '4px';
      hosts[1].querySelector('b').textContent = 'moved';
      const withThem = count();
      for (const host of hosts) host.remove();
      const withoutThem = count();
      const row = document.createElement('p');
      row.id = 'row';
      document.body.append(row);
      // The observer's records arrive on a turn of their own.
      await new Promise((resolve) => setTimeout(resolve, 0));
      const stop = _fsbHarvestStopInPage('t');
      return { before, withThem, withoutThem, withRow: count(), mutations: stop.mutation_count,
        nodes: stop.mutations.flatMap((entry) => [...entry.addedNodes, ...entry.removedNodes].map((node) => node._selector)) };
    })()`);
    assert.ok(result.before > 10);
    assert.equal(result.withThem, result.before);
    assert.equal(result.withoutThem, result.before);
    assert.equal(result.withRow, result.before + 1);
    assert.equal(result.mutations, 1);
    assert.deepEqual(result.nodes, ['#row']);
  } finally { await close(); }
});

test('native email and number inputs append at the end and replace with one insertion',
  { skip: !chrome }, async () => {
    const { ws, close } = await openFixture('editing-regressions.html');
    try {
      for (const [type, initial, extra, replacement] of [
        ['email', 'a@example.com', '.test', 'b@example.com'], ['number', '12', '34', '88']
      ]) {
        await evaluate(ws, `(() => {const field=document.getElementById('${type}');field.value=${JSON.stringify(initial)};field.focus();})()`);
        // Start at the beginning so the test proves End placement actually moved the caret.
        await cdp(ws, 'Input.dispatchKeyEvent', {type:'keyDown',key:'Home',code:'Home',windowsVirtualKeyCode:36,commands:['moveToBeginningOfDocument']});
        await cdp(ws, 'Input.dispatchKeyEvent', {type:'keyUp',key:'Home',code:'Home',windowsVirtualKeyCode:36});
        const { dispatch, input } = loadCdpTextInsertion(ws);
        assert.equal((await dispatch(1, extra, 'end', '#'+type)).success, true);
        assert.equal(await evaluate(ws, `document.getElementById('${type}').value`), initial+extra);
        assert.equal(input.filter(method => method === 'Input.insertText').length, 1);
        input.length=0;
        assert.equal((await dispatch(1, replacement, 'replace_all', '#'+type)).success, true);
        assert.equal(await evaluate(ws, `document.getElementById('${type}').value`), replacement);
        assert.equal(input.filter(method => method === 'Input.insertText').length, 1);
      }
    } finally { await close(); }
  });

async function dragFixture(ws) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await evaluate(ws, 'window.dragFixtureReady === true')) return;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error('The drag fixture did not load');
}

const flagPage = `<div id="drag" draggable="true" ondragstart="event.dataTransfer.setData('text/plain','safe')">Drag me</div>
  <div id="drop" ondragover="event.preventDefault()"
    ondrop="event.preventDefault();window.drops++;window.payload=event.dataTransfer.getData('text/plain');document.body.dataset.dropped='true'">Drop target</div>`;

async function dragCases(ws, body) {
  await dragFixture(ws);
  return evaluate(ws, `(async () => {
    const out = {}, later = fn => setTimeout(fn, 20), allow = event => event.preventDefault();
    const $ = selector => document.querySelector(selector);
    ${body}
    return out;
  })()`);
}

test('drag_drop finds its elements by selector, ref and either parameter name, and drops once',
  { skip: !chrome }, async () => {
    const { ws, close } = await openFixture('drag-drop.html');
    try {
      const results = await dragCases(ws, `
        const page = ${JSON.stringify(flagPage)};
        stage(page); out.css = result(await drag('#drag', '#drop'));
        stage(page); out.quoted = result(await drag('div[draggable="true"]', '#drop'));
        stage(page);
        const source = FSB.refMap.register($('#drag'), '#drag', 'generic', 'Drag me');
        const target = FSB.refMap.register($('#drop'), '#drop', 'generic', 'Drop target');
        out.refs = result(await drag(source, target));
        stage(page);
        out.schemaNames = result(await FSB.tools.dragdrop({ sourceSelector: '#drag', targetSelector: '#drop', steps: 2, holdMs: 1, stepDelayMs: 1 }));
        stage('<div draggable="true"><span id="grip">Grip</span></div><div id="drop" ondragover="event.preventDefault()"' +
          ' ondrop="window.drops++;document.body.dataset.dropped=\\'true\\'">Drop</div>');
        out.handle = result(await drag('#grip', '#drop'));
        stage('<div id="drag" draggable="true">Drag</div><div id="drop" ondragover="event.preventDefault()"' +
          ' ondrop="window.drops++;queueMicrotask(()=>{document.body.dataset.dropped=\\'true\\'})">Drop</div>');
        out.microtask = result(await drag('#drag', '#drop'));
      `);
      for (const name of ['css', 'quoted', 'refs', 'schemaNames']) {
        assert.equal(results[name].payload, 'safe', `${name} keeps one DataTransfer from dragstart to drop`);
      }
      for (const [name, value] of Object.entries(results)) {
        assert.equal(value.success, true, `${name}: ${value.error}`);
        assert.equal(value.method, 'html5_drag', name);
        assert.equal(value.hadEffect, true, name);
        assert.equal(value.dropped, 'true', name);
        assert.equal(value.drops, 1, name);
        assert.match(value.warning, /did not move/, `${name} reports only what it saw`);
        assert.equal(value.seen.pointerdown, undefined, `${name} must not run the pointer method after a drop`);
        assert.equal(value.seen.mousedown, undefined, `${name} must not run the mouse method after a drop`);
      }
    } finally { await close(); }
  });

test('drag_drop plays the drag the way a browser does',
  { skip: !chrome }, async () => {
    const { ws, close } = await openFixture('drag-drop.html');
    try {
      const results = await dragCases(ws, `
        // The usual pattern: remember event.target at dragstart and move it on drop.
        stage('<div id="col"><div id="card" draggable="true"><span id="grip">Grip</span> Title</div></div><div id="drop"></div>');
        let dragged = null;
        on(document, 'dragstart', event => { dragged = event.target; });
        on($('#drop'), 'dragover', allow);
        on($('#drop'), 'drop', () => $('#drop').append(dragged));
        out.innerElement = { ...result(await drag('#grip', '#drop')), started: dragged.id, cardIn: $('#card').parentElement.id, gripIn: $('#grip').parentElement.id };

        stage('<div id="drag" draggable="true" style="width:50px;height:50px">Drag</div>' +
          '<div id="drop" style="width:100px;height:100px;margin-top:30px"></div>');
        const box = { source: $('#drag').getBoundingClientRect(), target: $('#drop').getBoundingClientRect() };
        const inside = (event, rect) => event.clientX > rect.left && event.clientX < rect.right && event.clientY > rect.top && event.clientY < rect.bottom;
        const places = {};
        on($('#drag'), 'dragstart', event => { places.start = inside(event, box.source); });
        on($('#drop'), 'dragover', event => { places.over = inside(event, box.target); if (places.over) event.preventDefault(); });
        on($('#drop'), 'drop', event => { places.drop = inside(event, box.target); $('#drop').append(document.createElement('i')); });
        out.coordinates = { ...result(await drag('#drag', '#drop')), places };

        // A column at its limit refuses the drag, though its drop handler would still act.
        stage('<div id="todo"><div id="card" draggable="true">Card</div></div><div id="locked"></div>');
        on($('#locked'), 'drop', () => { window.drops++; $('#locked').append($('#card')); });
        out.refusedDrop = { ...result(await drag('#card', '#locked')), cardIn: $('#card').parentElement.id };

        stage('<div id="todo"><div id="card" draggable="true">Card</div></div><div id="done"></div>');
        on($('#card'), 'dragstart', allow);
        on($('#done'), 'dragover', allow);
        on($('#done'), 'drop', () => { window.drops++; $('#done').append($('#card')); });
        out.refusedDrag = { ...result(await drag('#card', '#done')), cardIn: $('#card').parentElement.id };

        stage('<drag-host></drag-host>');
        on(document, 'dragover', allow);
        on(document, 'drop', () => { window.drops++; document.body.dataset.dropped = 'true'; });
        out.composed = result(await drag('drag-host >>> #drag', 'drag-host >>> #drop'));

        // Pages decide on dragover from what dragenter set, often a tick later.
        const flagBoard = '<div id="drag" draggable="true">Drag</div><div id="drop">Drop</div>';
        stage(flagBoard);
        let accepts = false;
        on($('#drop'), 'dragenter', () => queueMicrotask(() => { accepts = true; }));
        on($('#drop'), 'dragover', event => { if (accepts) event.preventDefault(); });
        on($('#drop'), 'drop', () => { window.drops++; });
        out.acceptsLater = result(await drag('#drag', '#drop'));

        // Reordering live on dragover is common. One dragover must move a row once.
        const rows = 'ABCDE'.split('').map(id => '<li id="' + id + '" draggable="true">' + id + '</li>').join('');
        const liveList = () => {
          stage('<ul id="list">' + rows + '</ul>');
          let dragged = null;
          on($('#list'), 'dragstart', event => { dragged = event.target; });
          on($('#list'), 'dragover', event => {
            event.preventDefault();
            const over = event.target;
            if (over === dragged || over.parentElement !== $('#list')) return;
            const items = [...$('#list').children];
            if (items.indexOf(over) < items.indexOf(dragged)) over.before(dragged); else over.after(dragged);
          });
        };
        const order = () => [...$('#list').children].map(item => item.id).join('');
        liveList();
        out.liveReorder = { ...result(await drag('#A', '#C')), order: order() };
        liveList();
        out.liveNeighbour = { ...result(await drag('#A', '#B')), order: order() };

        // A refused drag can still end in a move the page made itself.
        stage('<div id="a"><div id="card" draggable="true">Card</div></div><div id="b"></div>');
        on(document, 'dragend', () => $('#b').append($('#card')));
        out.commitInDragend = { ...result(await drag('#card', '#b')), cardIn: $('#card').parentElement.id };

        const pixel = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
        const payloadOf = async (html, source) => {
          stage(html + '<ul id="drop"></ul>');
          on($('#drop'), 'dragover', allow);
          on($('#drop'), 'drop', event => {
            window.payload = ['text/uri-list', 'text/plain', 'text/html'].map(type => event.dataTransfer.getData(type));
            $('#drop').append(document.createElement('li'));
          });
          return result(await drag(source, '#drop'));
        };
        out.linkData = await payloadOf('<a id="link" href="https://example.com/doc">Doc</a>', '#link');
        out.explicitLinkData = await payloadOf('<a id="link" draggable="true" href="https://example.com/doc">Doc</a>', '#link');
        out.imageData = await payloadOf('<img id="pic" alt="x" src="' + pixel + '">', '#pic');
        out.linkedImageData = await payloadOf('<a href="https://example.com/product"><img id="pic" alt="x" src="' + pixel + '"></a>', '#pic');
        out.plainDivData = await payloadOf('<div id="box" draggable="true">Box</div>', '#box');
      `);

      assert.equal(results.innerElement.success, true, results.innerElement.error);
      assert.equal(results.innerElement.warning, undefined, 'the card really moved');
      assert.equal(results.innerElement.started, 'card', 'a drag starts from the draggable element');
      assert.equal(results.innerElement.cardIn, 'drop');
      assert.equal(results.innerElement.gripIn, 'card');
      assert.deepEqual(results.innerElement.dragLog,
        ['card:dragstart', 'drop:dragenter', 'drop:dragover', 'drop:drop', 'card:dragend']);

      assert.equal(results.coordinates.success, true, results.coordinates.error);
      assert.deepEqual(results.coordinates.places, { start: true, over: true, drop: true });

      assert.equal(results.refusedDrop.seen.drop, undefined, 'a refused target gets no drop');
      assert.deepEqual(results.refusedDrop.dragLog,
        ['card:dragstart', 'locked:dragenter', 'locked:dragover', 'locked:dragleave', 'card:dragend']);
      assert.equal(results.refusedDrop.cardIn, 'todo');
      assert.equal(results.refusedDrop.drops, 0);
      assert.equal(results.refusedDrop.success, false);
      assert.equal(results.refusedDrop.mayHaveExecuted, undefined, 'nothing was delivered, so a retry is safe');
      assert.equal(results.refusedDrop.seen.pointerdown, 1, 'the pointer method still gets its turn');

      assert.equal(results.refusedDrag.seen.dragover, undefined, 'a cancelled dragstart ends the drag');
      assert.equal(results.refusedDrag.seen.drop, undefined);
      assert.equal(results.refusedDrag.seen.dragend, undefined);
      assert.equal(results.refusedDrag.cardIn, 'todo');
      assert.equal(results.refusedDrag.success, false);
      assert.equal(results.refusedDrag.seen.pointerdown, 1);

      assert.equal(results.composed.success, true, results.composed.error);
      assert.equal(results.composed.dropped, 'true', 'listeners outside the shadow root see the drop');
      assert.equal(results.composed.drops, 1);

      assert.equal(results.acceptsLater.drops, 1, 'dragover comes a tick after dragenter');
      assert.equal(results.liveReorder.order, 'BCADE', 'matches a trusted drag');
      assert.equal(results.liveReorder.success, true, results.liveReorder.error);
      assert.equal(results.liveNeighbour.order, 'BACDE', 'matches a trusted drag');
      assert.equal(results.liveNeighbour.success, true, results.liveNeighbour.error);
      assert.equal(results.commitInDragend.success, true, results.commitInDragend.error);
      assert.equal(results.commitInDragend.method, 'html5_drag');
      assert.equal(results.commitInDragend.cardIn, 'b');
      assert.equal(results.commitInDragend.seen.pointerdown, undefined, 'a move the page made needs no fallback');
      for (const name of ['linkData', 'explicitLinkData']) {
        assert.equal(results[name].success, true, results[name].error);
        assert.equal(results[name].payload[0], 'https://example.com/doc', name);
        assert.equal(results[name].payload[1], 'https://example.com/doc', name);
        assert.match(results[name].payload[2], /<a id="link"/, name);
      }
      assert.match(results.imageData.payload[0], /^data:image\/gif/);
      assert.equal(results.imageData.payload[1], '', 'Chrome leaves text/plain empty for an image');
      assert.match(results.imageData.payload[2], /<img id="pic"/);
      assert.equal(results.linkedImageData.payload[0], 'https://example.com/product', 'an image in a link carries the link');
      assert.equal(results.linkedImageData.payload[1], '');
      assert.deepEqual(results.plainDivData.payload, ['', '', ''], 'nothing is invented for other elements');
    } finally { await close(); }
  });

test('drag_drop sees every kind of move, including inside shadow roots',
  { skip: !chrome }, async () => {
    const { ws, close } = await openFixture('drag-drop.html');
    try {
      // Absolute positioning keeps the card's place on screen, so each case can only
      // be seen through the DOM check it is named after.
      const results = await dragCases(ws, `
        const board = '<div id="a"><div id="card" draggable="true" style="position:absolute;left:0;top:0">Card</div>' +
          '<i id="peer"></i></div><section id="b"><ul id="items"><li></li></ul></section>';
        const dropThen = change => { stage(board); on($('#b'), 'dragover', allow); on($('#b'), 'drop', () => later(change)); };

        dropThen(() => $('#items').prepend($('#card')));
        out.parent = { ...result(await drag('#card', '#b')), cardIn: $('#card').parentElement.id };
        dropThen(() => $('#a').prepend($('#peer')));
        out.index = result(await drag('#card', '#b'));
        dropThen(() => $('#a').append(document.createElement('i')));
        out.sourceSiblings = result(await drag('#card', '#b'));
        dropThen(() => $('#b').after(document.createElement('i')));
        out.targetSiblings = result(await drag('#card', '#b'));
        dropThen(() => $('#b').append(document.createElement('i')));
        out.targetChild = result(await drag('#card', '#b'));

        stage('<div id="a"><div id="card" draggable="true" style="position:absolute;left:0;top:0"><span id="grip">Grip</span></div>' +
          '<i></i></div><section id="b"><ul id="items"><li></li></ul></section>');
        on($('#b'), 'dragover', allow);
        on($('#b'), 'drop', () => later(() => $('#items').prepend($('#card'))));
        out.ancestorMoved = { ...result(await drag('#grip', '#b')), cardIn: $('#card').parentElement.id };

        stage('<drag-host></drag-host>');
        const host = $('drag-host').shadowRoot;
        host.querySelector('#drag').style.cssText = 'position:absolute;left:0;top:0';
        on(host.querySelector('#drop'), 'dragover', allow);
        on(host.querySelector('#drop'), 'drop', () => later(() => host.querySelector('#wrap').remove()));
        out.removed = result(await drag('drag-host >>> #drag', 'drag-host >>> #drop'));

        stage('<flat-list></flat-list>');
        const list = $('flat-list').shadowRoot;
        list.querySelector('#one').draggable = true;
        on(list.querySelector('#three'), 'dragover', allow);
        on(list.querySelector('#three'), 'drop', () => later(() => list.append(list.querySelector('#one'))));
        out.shadowTopLevel = result(await drag('flat-list >>> #one', 'flat-list >>> #three'));

        stage('<div id="a"><div id="card" draggable="true" style="position:absolute;left:0;top:0">Card</div></div><flat-list></flat-list>');
        const targetList = $('flat-list').shadowRoot;
        on(targetList.querySelector('#three'), 'dragover', allow);
        on(targetList.querySelector('#three'), 'drop', () => later(() => targetList.append(document.createElement('i'))));
        out.shadowTargetSiblings = result(await drag('#card', 'flat-list >>> #three'));

        // Columns that trade their content on drop and stay where they are, as on
        // the-internet's drag_and_drop page. Agents often name the visible header.
        const columns = () => {
          stage('<div id="column-a" class="column" draggable="true"><header>A</header></div>' +
            '<div id="column-b" class="column" draggable="true"><header>B</header></div>');
          let picked = null;
          for (const column of document.querySelectorAll('.column')) {
            on(column, 'dragstart', event => { picked = column; event.dataTransfer.setData('text/html', column.innerHTML); });
            on(column, 'dragover', allow);
            on(column, 'drop', event => {
              if (picked === column) return;
              picked.innerHTML = column.innerHTML;
              column.innerHTML = event.dataTransfer.getData('text/html');
            });
          }
        };
        const heads = () => [...document.querySelectorAll('.column header')].map(head => head.textContent).join('');
        columns();
        out.swap = { ...result(await drag('#column-a', '#column-b')), heads: heads() };
        columns();
        out.swapByHeader = { ...result(await drag('#column-a header', '#column-b')), heads: heads() };

        stage('<div id="from" draggable="true" style="position:absolute;left:0;top:0;width:80px;height:40px">Task</div>' +
          '<div id="to" style="position:absolute;left:0;top:100px;width:80px;height:40px"></div>');
        on($('#to'), 'dragover', allow);
        on($('#to'), 'drop', () => { $('#to').textContent = $('#from').textContent; $('#from').textContent = ''; });
        out.handOver = { ...result(await drag('#from', '#to')), texts: [$('#from').textContent, $('#to').textContent] };
      `);
      assert.equal(results.parent.cardIn, 'items');
      assert.equal(results.ancestorMoved.cardIn, 'items');
      assert.equal(results.swap.heads, 'BA', 'the columns traded their headers');
      assert.equal(results.swapByHeader.heads, 'BA');
      assert.deepEqual(results.handOver.texts, ['', 'Task']);
      for (const name of ['swap', 'swapByHeader', 'handOver']) {
        assert.equal(results[name].hadEffect, true, name);
        assert.equal(results[name].seen.drop, 1, `${name} drops once`);
      }
      for (const [name, value] of Object.entries(results)) {
        assert.equal(value.success, true, `${name}: ${value.error}`);
        assert.equal(value.method, 'html5_drag', name);
        assert.equal(value.warning, undefined, name);
        assert.equal(value.seen.pointerdown, undefined, name);
      }
    } finally { await close(); }
  });

test('drag_drop reaches the pointer method when HTML5 cannot apply, and stops once it worked',
  { skip: !chrome }, async () => {
    const { ws, close } = await openFixture('drag-drop.html');
    try {
      const results = await dragCases(ws, `
        const pointerBoard = () => {
          const primary = {};
          on($('#card'), 'pointerdown', event => { primary.down = event.isPrimary; });
          on(document, 'pointermove', event => { primary.move = event.isPrimary; });
          // dnd-kit ignores a press that is not the primary pointer.
          on(document, 'pointerup', event => { primary.up = event.isPrimary; if (primary.down && primary.move && primary.up) $('#b').append($('#card')); });
        };
        const div = '<div id="a"><span>Kept</span><div id="card">Card</div></div><div id="b"></div>';
        const link = '<div id="a"><span>Kept</span><a id="card" href="#x">Card</a></div><div id="b"></div>';
        stage(div); pointerBoard();
        out.plainDiv = result(await drag('#card', '#b'));
        stage(link); pointerBoard();
        on(document, 'dragover', allow); on(document, 'drop', allow);
        out.guardedLink = result(await drag('#card', '#b'));
        stage(link); pointerBoard();
        document.body.dataset.overlay = 'shown';
        on(document, 'dragover', allow);
        on(document, 'drop', event => { event.preventDefault(); document.body.dataset.overlay = 'hidden'; });
        out.overlayLink = result(await drag('#card', '#b'));

        stage('<div id="card" style="position:absolute;left:0;top:200px">Card</div><div id="b" style="position:absolute;left:300px;top:200px">Target</div>');
        let held = false;
        on($('#card'), 'pointerdown', () => { held = true; });
        on(document, 'pointermove', event => { if (held) $('#card').style.left = event.clientX + 'px'; });
        on(document, 'pointerup', () => { held = false; });
        out.freeDrag = result(await drag('#card', '#b'));

        stage('<div id="card" style="position:absolute;left:100px;top:0">Card</div><div id="b" style="position:absolute;left:100px;top:300px">Target</div>');
        held = false;
        on($('#card'), 'pointerdown', () => { held = true; });
        on(document, 'pointermove', event => { if (held) $('#card').style.top = event.clientY + 'px'; });
        on(document, 'pointerup', () => { held = false; });
        out.freeDragDown = result(await drag('#card', '#b'));

        // The grip's sideways gap to the row never closes, but the rows do reorder.
        const gripList = move => {
          stage('<ul id="list" style="width:300px;padding:0">' + ['A', 'B', 'C', 'D'].map(id =>
            '<li id="' + id + '" style="height:40px;list-style:none"><span id="g' + id + '" style="display:inline-block;width:24px">=</span> ' + id + '</li>').join('') + '</ul>');
          let gripped = false;
          on($('#gA'), 'pointerdown', () => { gripped = true; });
          on(document, 'pointerup', () => { if (gripped) move(); gripped = false; });
        };
        gripList(() => $('#C').after($('#A')));
        out.gripReorder = result(await drag('#gA', '#C'));
        // Swapping neighbours crosses the target without shrinking the gap at all.
        gripList(() => $('#B').after($('#A')));
        out.gripSwap = result(await drag('#gA', '#B'));
      `);
      const shadowPress = await dragCases(ws, `
        stage('<flat-list></flat-list><div id="b">Target</div>');
        out.value = result(await drag('flat-list >>> #three', '#b'));
      `);
      assert.equal(shadowPress.value.seen.pointerdown, 1, 'a press inside a shadow root reaches the document');
      assert.equal(shadowPress.value.seen.mousedown, 1);
      assert.equal(results.plainDiv.seen.dragstart, undefined, 'a browser starts no HTML5 drag from a plain div');
      assert.equal(results.guardedLink.seen.drop, 1, 'a link can drag natively, so the drop is delivered first');
      for (const [name, value] of Object.entries(results)) {
        assert.equal(value.success, true, `${name}: ${value.error}`);
        assert.equal(value.method, 'pointer_events', name);
        assert.equal(value.seen.pointerdown, 1, name);
        assert.equal(value.seen.mousedown, undefined, `${name} must not run the mouse method after it worked`);
      }
    } finally { await close(); }
  });

test('drag_drop never claims a move it did not see, and never invites a repeat of a delivered drop',
  { skip: !chrome }, async () => {
    const { ws, close } = await openFixture('drag-drop.html');
    try {
      const results = await dragCases(ws, `
        const source = '<div id="a"><div id="drag" draggable="true">Drag</div></div>';
        const reacted = {}, unknown = {};
        stage(source + '<div id="drop" ondragover="event.preventDefault()"><p id="toast"></p></div>');
        on($('#drop'), 'drop', () => { $('#toast').textContent = 'Column is full'; });
        reacted.refusalMessage = result(await drag('#drag', '#drop'));
        stage(source + '<div id="drop" ondragover="event.preventDefault()"></div><ul id="log"></ul>');
        on($('#drop'), 'drop', () => $('#log').append(document.createElement('li')));
        reacted.elsewhere = result(await drag('#drag', '#drop'));
        stage(source + '<div id="drop" ondragover="event.preventDefault()"></div><p id="status">Waiting</p>');
        on($('#drop'), 'drop', () => { $('#status').firstChild.data = 'Dropped'; });
        reacted.textOnly = result(await drag('#drag', '#drop'));
        stage(source + '<div id="drop" ondragover="event.preventDefault()"></div>');
        on($('#drop'), 'drop', () => $('#drop').append($('#drag')));
        on(document, 'dragend', () => $('#a').append($('#drag')));
        reacted.undone = result(await drag('#drag', '#drop'));
        stage('<div id="a"><div id="drag" draggable="true">Drag</div></div><flat-list></flat-list>');
        const list = $('flat-list').shadowRoot;
        on(list.querySelector('#three'), 'dragover', allow);
        on(list.querySelector('#three'), 'drop', () => { list.querySelector('#three').dataset.dropped = 'true'; });
        reacted.targetShadow = result(await drag('#drag', 'flat-list >>> #three'));
        stage('<flat-list></flat-list><div id="drop" ondragover="event.preventDefault()"></div>');
        const own = $('flat-list').shadowRoot;
        own.querySelector('#one').draggable = true;
        on($('#drop'), 'drop', () => { own.querySelector('#three').dataset.dropped = 'true'; });
        reacted.sourceShadow = result(await drag('flat-list >>> #one', '#drop'));
        // None of these is a swap: one end changes, one end holds the other, or only
        // flags change on both ends.
        stage(source + '<div id="drop" ondragover="event.preventDefault()"></div>');
        on($('#drop'), 'drop', () => { $('#drag').textContent = 'Picked'; });
        reacted.sourceOnly = result(await drag('#drag', '#drop'));
        stage('<div id="drop" ondragover="event.preventDefault()"><div id="drag" draggable="true">Drag</div><p id="note"></p></div>');
        on($('#drop'), 'drop', () => { $('#drag').textContent = 'Dropped'; $('#note').textContent = 'Already in this column'; });
        reacted.nested = result(await drag('#drag', '#drop'));
        stage('<div id="a"><div id="drag" draggable="true" aria-grabbed="true">Drag</div></div>' +
          '<div id="drop" aria-dropeffect="move" ondragover="event.preventDefault()"></div>');
        on($('#drop'), 'drop', () => { $('#drag').setAttribute('aria-grabbed', 'false'); $('#drop').setAttribute('aria-dropeffect', 'none'); });
        reacted.flagsOnly = result(await drag('#drag', '#drop'));

        stage(source + '<div id="drop" ondragover="event.preventDefault()" ondrop="event.preventDefault();window.drops++">Drop</div>');
        unknown.memoryOnly = result(await drag('#drag', '#drop'));
        stage(source + '<div id="drop" ondragover="event.preventDefault()">Drop</div>');
        unknown.noDropHandler = result(await drag('#drag', '#drop'));
        stage(source + '<div id="drop" class="over" ondragover="event.preventDefault()"' +
          ' ondrop="event.preventDefault();window.drops++;this.classList.remove(\\'over\\')">Drop</div>');
        unknown.classOnly = result(await drag('#drag', '#drop'));
        stage(source + '<div id="drop" ondragover="event.preventDefault()"' +
          ' ondrop="event.preventDefault();window.drops++;this.style.outline=\\'none\\'">Drop</div>');
        unknown.styleOnly = result(await drag('#drag', '#drop'));
        stage('<flat-list draggable="true"></flat-list><div id="drop" ondragover="event.preventDefault()">Drop</div>');
        unknown.draggableHost = result(await drag('flat-list >>> #three', '#drop'));
        stage(source + '<div id="drop" ondragover="event.preventDefault()" ondrop="event.preventDefault()">Drop</div><p id="ticker"></p>');
        let tick = 0;
        every(1, () => { $('#ticker').textContent = String(++tick); });
        unknown.textNoise = result(await drag('#drag', '#drop'));
        out.ticks = tick;

        stage('<a id="drag" href="#x">Link</a><div id="drop" ondragover="event.preventDefault()" ondrop="event.preventDefault();window.drops++">Drop</div>');
        out.link = result(await drag('#drag', '#drop'));
        out.reacted = reacted; out.unknown = unknown;
      `);
      for (const [name, value] of Object.entries(results.reacted)) {
        assert.equal(value.success, true, `${name}: ${value.error}`);
        assert.match(value.warning, /did not move/, name);
        assert.equal(value.seen.pointerdown, undefined, name);
      }
      for (const [name, value] of Object.entries(results.unknown)) {
        assert.equal(value.success, false, name);
        assert.equal(value.outcome, 'unknown', name);
        assert.equal(value.mayHaveExecuted, true, name);
        assert.equal(value.method, 'html5_drag', name);
        assert.match(value.error, /inspect the page before retrying/, name);
        assert.equal(value.seen.pointerdown, undefined, `${name} must not run another method`);
        assert.equal(value.seen.mousedown, undefined, `${name} must not run another method`);
      }
      assert.ok(results.ticks > 5, 'the page kept changing during the drag');
      assert.equal(results.link.outcome, 'unknown', 'a delivered drop stays unconfirmed after the fallbacks fail');
      assert.equal(results.link.mayHaveExecuted, true);
      assert.equal(results.link.seen.pointerdown, 1, 'a link still tries the pointer method');
      assert.equal(results.link.drops, 1);
    } finally { await close(); }
  });

test('drag_drop fails plainly when nothing was delivered, and rejects what it cannot use',
  { skip: !chrome }, async () => {
    const { ws, close } = await openFixture('drag-drop.html');
    try {
      const results = await dragCases(ws, `
        const page = '<div id="drag" draggable="true">Drag</div><p id="note">Text</p><div id="drop">Drop</div>';
        stage(page); out.nothing = result(await drag('#drag', '#drop'));
        stage('<div id="spacer"></div><div id="card">Card</div><div id="b">Target</div>');
        on(document, 'pointerup', () => { $('#spacer').style.height = '300px'; });
        out.reflow = result(await drag('#card', '#b'));
        stage('<div style="display:flex"><div id="spacer" style="width:0"></div><div id="card">Card</div><div style="width:40px"></div><div id="b">Target</div></div>');
        on(document, 'pointerup', () => { $('#spacer').style.width = '300px'; });
        out.reflowSideways = result(await drag('#card', '#b'));

        // Motion that is not a move: none of these may read as a completed drag.
        const motion = '<style>@keyframes pulse{50%{transform:scale(1.3)}}@keyframes bob{50%{transform:translateY(12px)}}' +
          '.pulse{animation:pulse .5s infinite}.bob{animation:bob .4s infinite}' +
          '.lift{transition:transform 300ms ease}.dragging{transform:scale(1.05) rotate(3deg)}' +
          '.home{transition:transform 250ms ease}</style>';
        stage(motion + '<div id="card" style="width:80px">Card</div><div id="b" class="pulse" style="width:80px;margin-top:200px">Target</div>');
        out.pulsingTarget = result(await drag('#card', '#b'));
        stage(motion + '<div id="card" class="bob" style="width:80px">Card</div><div id="b" style="width:80px;margin-top:200px">Target</div>');
        out.bobbingCard = result(await drag('#card', '#b'));
        stage(motion + '<div id="card" class="lift" draggable="true" style="width:200px">Card</div><div id="b" style="margin-top:200px">Target</div>');
        on($('#card'), 'dragstart', () => $('#card').classList.add('dragging'));
        on($('#card'), 'dragend', () => $('#card').classList.remove('dragging'));
        out.liftUnwinding = result(await drag('#card', '#b'));
        stage(motion + '<div id="card" class="home" style="width:80px">Card</div><div id="b" style="width:80px;margin-top:300px">Target</div>');
        let pressed = false;
        on($('#card'), 'pointerdown', () => { pressed = true; });
        on(document, 'pointermove', event => { if (pressed) $('#card').style.transform = 'translateY(' + event.clientY + 'px)'; });
        on(document, 'pointerup', () => { pressed = false; $('#card').style.transform = ''; });
        out.snapBack = result(await drag('#card', '#b'));
        stage('<div id="a"><div id="card" draggable="true">Card</div></div><div id="b">Target</div>');
        on($('#card'), 'dragstart', () => $('#a').append(document.createElement('hr')));
        on($('#card'), 'dragend', () => setTimeout(() => $('#a hr').remove(), 0));
        out.placeholder = result(await drag('#card', '#b'));
        stage('<div id="card" style="position:absolute;left:0;top:0">Card</div><div id="b" style="position:absolute;left:0;top:1px">Target</div>');
        on(document, 'pointerup', () => { $('#card').style.top = '1px'; });
        out.touching = result(await drag('#card', '#b'));

        // A refusal the page shows is not a move, however close to the card it lands.
        const locked = '<div id="todo"><div id="card" draggable="true">Card</div></div><ul id="locked"></ul>';
        stage(locked);
        on($('#locked'), 'dragenter', () => $('#locked').append(document.createElement('li')));
        out.refusalOnEnter = result(await drag('#card', '#locked'));
        stage(locked);
        on(document, 'dragend', () => $('#todo').append(document.createElement('p')));
        out.refusalOnEnd = result(await drag('#card', '#locked'));
        stage('<div id="card" draggable="true" style="width:80px">Card</div><div id="b" style="position:fixed;bottom:0;left:0;width:80px;height:30px">Zone</div>');
        on($('#b'), 'dragenter', () => { $('#b').style.height = '500px'; });
        out.growingZone = result(await drag('#card', '#b'));
        stage(page);
        out.missingSource = await drag('#missing', '#drop');
        out.missingTarget = await drag('#drag', '#missing');
        out.invalidSource = await drag('div[', '#drop');
        out.unknownRef = await drag('e999', '#drop');
        out.textNode = await drag('//p[@id="note"]/text()', '#drop');
        out.number = await FSB.tools.dragdrop({ sourceRef: 5, targetRef: '#drop' });
        out.noArguments = await FSB.tools.dragdrop({});
        const stale = FSB.refMap.register($('#drag'), '#drop', 'generic', 'Gone');
        $('#drag').remove();
        out.staleRef = await drag(stale, '#drop');
      `);
      assert.equal(results.nothing.success, false);
      assert.equal(results.nothing.error, 'All drag methods failed - use keyboard move alternative');
      assert.equal(results.nothing.hadEffect, false);
      assert.equal(results.nothing.outcome, undefined);
      assert.equal(results.nothing.mayHaveExecuted, undefined);
      assert.equal(results.nothing.seen.pointerdown, 1);
      assert.equal(results.nothing.seen.mousedown, 1);
      for (const name of ['reflow', 'reflowSideways', 'pulsingTarget', 'bobbingCard', 'liftUnwinding', 'snapBack', 'placeholder', 'touching',
        'refusalOnEnter', 'refusalOnEnd', 'growingZone']) {
        assert.equal(results[name].success, false, `${name} did not move the card`);
        assert.equal(results[name].error, 'All drag methods failed - use keyboard move alternative', name);
        assert.equal(results[name].seen.mousedown, 1, `${name} still tries the mouse method`);
      }
      assert.equal(results.missingSource.error, 'Source element not found: #missing');
      assert.equal(results.missingTarget.error, 'Target element not found: #missing');
      assert.equal(results.invalidSource.error, 'Source element not found: div[');
      assert.equal(results.unknownRef.error, 'Source element not found: e999');
      assert.equal(results.textNode.error, 'Source element not found: //p[@id="note"]/text()');
      assert.equal(results.number.error, 'Source element not found: 5');
      assert.match(results.staleRef.error, /^Source element not found: e\d+$/, 'a stale ref never falls back to its selector');
      assert.match(results.noArguments.error, /sourceSelector and targetSelector are required/);
    } finally { await close(); }
  });

test('Chrome can recover a hung renderer over an established debugger session', { skip: !chrome }, async () => {
  const { ws, close } = await openFixture('nested-text-editor.html');
  try {
    const background = readFileSync(new URL('../extension/background.js', import.meta.url), 'utf8');
    const start = background.indexOf('async function recoverStalledTabNavigation(');
    const end = background.indexOf('\nasync function requireForegroundNativeInput', start);
    const recover = vm.runInNewContext(`${background.slice(start, end)}\nrecoverStalledTabNavigation`, {
      chrome: {
        scripting: { executeScript: async ({ func }) => [{ result: await evaluate(ws, `(${func})()`) }] },
        debugger: { sendCommand: (_target, method) => cdp(ws, method), detach: async () => {} }
      },
      FsbCdpLease: { acquire: async () => ({ release() {} }) },
      keyboardEmulator: { isAttachedTo: () => true },
      attachFsbDebugger: async () => { throw new Error('Must reuse the established FSB debugger session'); },
      setTimeout, clearTimeout
    });
    await evaluate(ws, 'setTimeout(() => { const end = Date.now() + 30000; while (Date.now() < end) {} }, 0); true');
    await sleep(100);
    const startedAt = Date.now();
    assert.equal(await recover(1, () => true), true);
    assert.ok(Date.now() - startedAt < 5000, 'recovery interrupts the loop before it expires');
    await cdp(ws, 'Page.navigate', { url: new URL('./fixtures/nested-text-editor.html', import.meta.url).href });
    let ready = false;
    for (let i = 0; i < 30 && !ready; i++) {
      ready = await evaluate(ws, 'location.href.includes("nested-text-editor.html") && document.readyState === "complete"');
      if (!ready) await sleep(50);
    }
    assert.equal(ready, true);
  } finally { await close(); }
});

test('Chrome recovery stays bounded when attaching to an already-hung renderer', { skip: !chrome }, async () => {
  const { ws, close, debuggerUrl } = await openFixture('nested-text-editor.html');
  let recoverySocket;
  let released = false;
  try {
    const background = readFileSync(new URL('../extension/background.js', import.meta.url), 'utf8');
    const start = background.indexOf('async function recoverStalledTabNavigation(');
    const end = background.indexOf('\nasync function requireForegroundNativeInput', start);
    const recover = vm.runInNewContext(`${background.slice(start, end)}\nrecoverStalledTabNavigation`, {
      chrome: {
        scripting: { executeScript: async ({ func }) => [{ result: await evaluate(ws, `(${func})()`) }] },
        debugger: { sendCommand: (_target, method) => cdp(recoverySocket, method),
          detach: async () => { recoverySocket?.close(); } }
      },
      FsbCdpLease: { acquire: async () => ({ release() { released = true; } }) },
      attachFsbDebugger: async () => {
        recoverySocket = new WebSocketClient(debuggerUrl);
        await new Promise((resolve, reject) => {
          recoverySocket.addEventListener('open', resolve, { once: true });
          recoverySocket.addEventListener('error', reject, { once: true });
        });
      }, setTimeout, clearTimeout
    });
    await evaluate(ws, 'setTimeout(() => { const end = Date.now() + 30000; while (Date.now() < end) {} }, 0); true');
    await sleep(100);
    const startedAt = Date.now();
    try {
      assert.equal(await recover(1, () => true), true);
    } catch (error) {
      assert.match(error.message, /Navigation recovery timed out/);
    }
    assert.ok(Date.now() - startedAt < 5000);
    assert.equal(released, true);
  } finally { recoverySocket?.close(); await close(); }
});

// A disposable MV3 extension uses the real debugger API and the production
// dispatcher/registry/session code. No inspector session is opened on the
// controlled page by the test runner, so it cannot accidentally warm that page.
// Recovery crashes a renderer, so on Linux this needs a kernel.core_pattern that
// does not pipe to a handler such as systemd-coredump (see the CI workflows).
test('MV3 public navigation recovers owned tabs before and after keyboard input', { skip: !chrome }, async () => {
  const fixture = await openFixture('nested-text-editor.html');
  const server = createServer((request, response) => {
    // A parser-blocking script that never arrives keeps /blocked loading.
    if (request.url === '/never') return response.writeHead(200, { 'content-type': 'text/javascript' });
    if (request.url === '/no-content') return response.writeHead(204).end();
    response.writeHead(200, { 'content-type': 'text/html' });
    response.end(request.url === '/blocked' ? '<p>loading</p><script src="/never"></script>'
      : request.url === '/loop'
      ? '<script>const end=Date.now()+30000;while(Date.now()<end){}</script>'
      : request.url === '/destination' ? '<p id="destination">recovered</p>' : '<input id="field">');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const extensionDir = mkdtempSync(join(tmpdir(), 'fsb-navigation-extension-'));
  let browserSocket, workerSocket;
  try {
    mkdirSync(join(extensionDir, 'utils'));
    mkdirSync(join(extensionDir, 'ws'));
    for (const file of ['utils/cdp-lease.js', 'utils/debugger-sessions.js', 'utils/agent-registry.js',
      'utils/keyboard-emulator.js', 'utils/screenshot-capture.js', 'ws/mcp-tool-dispatcher.js']) {
      cpSync(new URL('../extension/' + file, import.meta.url), join(extensionDir, file));
    }
    const source = readFileSync(new URL('../extension/background.js', import.meta.url), 'utf8');
    const section = (start, end) => source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)));
    const workerSource = `
      importScripts('utils/cdp-lease.js', 'utils/debugger-sessions.js', 'utils/agent-registry.js', 'utils/keyboard-emulator.js', 'utils/screenshot-capture.js', 'ws/mcp-tool-dispatcher.js');
      globalThis.__uatLogs = [];
      const __uatStarted = Date.now();
      chrome.debugger.onEvent.addListener((source, method) => {
        if (method.startsWith('Inspector.')) __uatLogs.push({ name: method, tabId: source.tabId, ms: Date.now() - __uatStarted });
      });
      chrome.debugger.onDetach.addListener((source, reason) => __uatLogs.push({ name: 'detached', reason, tabId: source.tabId, ms: Date.now() - __uatStarted }));
      globalThis.automationLogger = { debug: (name, data) => __uatLogs.push({name, ...data, ms: Date.now() - __uatStarted}), logActionExecution() {}, error() {}, info() {}, warn() {} };
      let keyboardEmulator = null;
      ${section('function isCdpDebuggerContention(', '\nasync function runLegacyCdpMessageWithLease(')}
      ${section('async function recoverStalledTabNavigation(', '\nasync function dispatchCdpTextInsertion(')}
      ${section('function initializeKeyboardEmulator(', '\n// Reconcile the KeyboardEmulator')}
      ${section('async function handleKeyboardDebuggerAction(', '\n/**\n * Clean up keyboard emulator resources')}
      globalThis.fsbAgentRegistryInstance = new FsbAgentRegistry.AgentRegistry();
      globalThis.__uatReady = fsbAgentRegistryInstance.hydrate();
    `;
    writeFileSync(join(extensionDir, 'background.js'), workerSource);
    writeFileSync(join(extensionDir, 'manifest.json'), JSON.stringify({
      manifest_version: 3, name: 'FSB navigation test', version: '1.0',
      permissions: ['debugger', 'scripting', 'tabs', 'storage', 'webNavigation'],
      host_permissions: ['<all_urls>'], background: { service_worker: 'background.js' }
    }));
    browserSocket = new WebSocketClient(fixture.browserDebuggerUrl);
    await new Promise(resolve => browserSocket.addEventListener('open', resolve, { once: true }));
    const loaded = await cdp(browserSocket, 'Extensions.loadUnpacked', { path: extensionDir });
    let worker;
    for (let i = 0; i < 60 && !worker; i++) {
      const targets = await (await fetch(`http://127.0.0.1:${fixture.port}/json`)).json();
      worker = targets.find(target => target.type === 'service_worker' && target.url.startsWith(`chrome-extension://${loaded.id}/`));
      if (!worker) await sleep(100);
    }
    assert.ok(worker, 'test extension service worker started');
    workerSocket = new WebSocketClient(worker.webSocketDebuggerUrl);
    await new Promise(resolve => workerSocket.addEventListener('open', resolve, { once: true }));
    // The worker target can be listed before its script has run.
    for (let i = 0; i < 50 && !(await evaluate(workerSocket, 'typeof __uatReady !== "undefined"')); i++) await sleep(100);
    await evaluate(workerSocket, '__uatReady');
    const agent = await evaluate(workerSocket, 'fsbAgentRegistryInstance.registerAgent()');
    const agentId = agent.agentId;
    assert.ok(agentId);
    const open = async (url, active = false) => evaluate(workerSocket,
      `dispatchMcpToolRoute({tool:'open_tab',params:${JSON.stringify({ url, active, agentId })}})`);
    const route = async (tool, params) => evaluate(workerSocket,
      `dispatchMcpToolRoute({tool:${JSON.stringify(tool)},params:${JSON.stringify({ ...params, agentId })}})`);
    for (const keyboard of [false, true]) {
      // Timer starts only after the debugger is confirmed ready, via the same
      // public tab creation and binding paths that the installed extension uses.
      const opened = await open(origin + '/field', keyboard);
      assert.equal(opened.success, true, JSON.stringify(opened));
      const tabId = opened.tabId;
      assert.equal(await evaluate(workerSocket, `FsbDebuggerSessions.isReady(${tabId})`), true);
      await sleep(200);
      if (keyboard) {
        await evaluate(workerSocket, `chrome.scripting.executeScript({target:{tabId:${tabId}},func:()=>document.getElementById('field').focus()})`);
        const pressed = await evaluate(workerSocket, `new Promise(resolve=>handleKeyboardDebuggerAction({method:'pressKey',key:'ArrowRight'},{tab:{id:${tabId}}},resolve))`);
        assert.equal(pressed.success, true, JSON.stringify(pressed));
        assert.equal(await evaluate(workerSocket, `FsbDebuggerSessions.isReady(${tabId})`), true);
        const captured = await evaluate(workerSocket, `FsbScreenshotCapture.capture({mode:'viewport'},${tabId}).then(result=>({success:result.success,code:result.code}))`);
        assert.equal(captured.success, true, JSON.stringify(captured));
      }
      await evaluate(workerSocket, `chrome.scripting.executeScript({target:{tabId:${tabId}},func:()=>{const end=Date.now()+30000;while(Date.now()<end){}}}).catch(()=>{}); true`);
      await sleep(250);
      if (keyboard) {
        const capture = await evaluate(workerSocket, `FsbScreenshotCapture.capture({mode:'viewport'},${tabId},{deadlineMs:50}).then(result=>({success:result.success,code:result.code}))`);
        assert.equal(capture.code, 'PAGE_UNRESPONSIVE');
        assert.equal(await evaluate(workerSocket, `FsbDebuggerSessions.isReady(${tabId})`), true);
      }
      const started = Date.now();
      const navigated = await route('navigate', { tabId, ownershipToken: opened.ownershipToken,
        url: origin + '/destination' });
      assert.equal(navigated.success, true, JSON.stringify({ navigated, logs: await evaluate(workerSocket, '__uatLogs'),
        chrome: fixture.stderr().slice(-3000) }));
      assert.equal(navigated.recovered, true, JSON.stringify(await evaluate(workerSocket, '__uatLogs')));
      assert.ok(Date.now() - started < 5000, 'navigation interrupts rather than waiting for the loop');
      const destination = await evaluate(workerSocket, `chrome.scripting.executeScript({target:{tabId:${tabId}},func:()=>document.getElementById('destination')?.textContent})`);
      assert.equal(destination[0].result, 'recovered');
      await evaluate(workerSocket, `chrome.tabs.remove(${tabId})`);
    }
    // A loop running immediately at destination load is protected by the blank
    // page attachment too; it does not depend on a preceding keyboard request.
    const immediate = await open(origin + '/loop');
    assert.equal(immediate.success, true);
    await sleep(200);
    const nav = await route('navigate', { tabId: immediate.tabId, ownershipToken: immediate.ownershipToken,
      url: origin + '/destination' });
    assert.equal(nav.success, true, JSON.stringify({ nav, logs: await evaluate(workerSocket, '__uatLogs'),
      chrome: fixture.stderr().slice(-3000) }));
    assert.equal(nav.recovered, true);
    await evaluate(workerSocket, `chrome.tabs.remove(${immediate.tabId})`);
    // Leaving a page that is still loading aborts that page's own load; the
    // navigation itself succeeds. A navigation that loads no document still
    // fails at once.
    const loading = await open(origin + '/field');
    assert.equal(loading.success, true, JSON.stringify(loading));
    const blocked = await route('navigate', { tabId: loading.tabId, ownershipToken: loading.ownershipToken,
      url: origin + '/blocked' });
    assert.equal(blocked.success, true, JSON.stringify(blocked));
    const left = await route('navigate', { tabId: loading.tabId, ownershipToken: blocked.ownershipToken,
      url: origin + '/destination' });
    assert.equal(left.success, true, JSON.stringify(left));
    assert.equal(left.recovered, undefined, 'an idle page that is still parsing is not recovered');
    const empty = await route('navigate', { tabId: loading.tabId, ownershipToken: left.ownershipToken,
      url: origin + '/no-content' });
    assert.equal(empty.errorCode, 'navigation_failed', JSON.stringify(empty));
    await evaluate(workerSocket, `chrome.tabs.remove(${loading.tabId})`);
    const released = await open(origin + '/field');
    await evaluate(workerSocket, `fsbAgentRegistryInstance.releaseAgent(${JSON.stringify(agentId)})`);
    await evaluate(workerSocket, 'FsbDebuggerSessions.releaseUnowned()');
    assert.equal(await evaluate(workerSocket, `FsbDebuggerSessions.isAttachedTo(${released.tabId})`), false);
    const target = await evaluate(workerSocket, `chrome.debugger.getTargets().then(targets=>targets.find(target=>target.tabId===${released.tabId}))`);
    assert.equal(target.attached, false);
    await evaluate(workerSocket, `chrome.tabs.remove(${released.tabId})`);
    const logs = await evaluate(workerSocket, '__uatLogs');
    assert.ok(logs.filter(row => row.name === 'Navigation renderer recovery attached').every(row => row.reused === true));
  } finally {
    workerSocket?.close(); browserSocket?.close();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await fixture.close();
    rmSync(extensionDir, { recursive: true, force: true });
  }
});

// Chrome ends an extension's debugger session when a second extension opens a
// frame on the page, as iCloud Passwords does under a login field, and gives it
// no new one while the frame is there. The second extension here does the same:
// each focus of the field brings a new list, and closing it only hides it.
// Seen in CI on 2026-12-26: Chrome ends the session before the frame is there,
// and one taken in that moment is granted and answers nothing later.
test('MV3 a password manager\'s list does not keep FSB out of the tab it works in', { skip: !chrome }, async () => {
  const fixture = await openFixture('nested-text-editor.html');
  const server = createServer((request, response) => {
    response.writeHead(200, { 'content-type': 'text/html' });
    response.end('<title>Sign in</title><input id="user"><button id="other">Other</button><script>onload = () => user.focus()</script>');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const folder = mkdtempSync(join(tmpdir(), 'fsb-second-extension-'));
  let browserSocket, workerSocket;
  try {
    const extension = (name, manifest, files) => {
      const path = join(folder, name);
      mkdirSync(path);
      writeFileSync(join(path, 'manifest.json'), JSON.stringify({ manifest_version: 3, name, version: '1.0', ...manifest }));
      for (const [file, content] of Object.entries(files)) writeFileSync(join(path, file), content);
      return path;
    };
    const utility = name => readFileSync(new URL('../extension/utils/' + name, import.meta.url), 'utf8');
    const fsb = extension('fsb', {
      permissions: ['debugger', 'scripting', 'tabs', 'storage'], host_permissions: ['<all_urls>'],
      background: { service_worker: 'background.js' }
    }, {
      'background.js': `${['cdp-lease.js', 'visibility-lease.js', 'debugger-sessions.js'].map(utility).join('\n')}
        const agentTabs = new Set();
        globalThis.fsbAgentRegistryInstance = { getOwner: tabId => agentTabs.has(tabId) ? 'agent' : null };
        const inPage = (tabId, func) => chrome.scripting.executeScript({ target: { tabId }, func })
          .then(([answer]) => answer.result, () => 'no page yet');
        globalThis.__uat = {
          async open(url) {
            const tab = await chrome.tabs.create({ url: 'about:blank', active: false });
            agentTabs.add(tab.id);
            await FsbDebuggerSessions.retain(tab.id);
            await chrome.tabs.update(tab.id, { url });
            return tab.id;
          },
          // The list as the page has it, and whether FSB has its session.
          state: async tabId => ({ ready: FsbDebuggerSessions.isReady(tabId), list: await inPage(tabId, () => {
            const box = [...document.body.children].find(element => element.localName === 'div');
            return !box ? 'none' : getComputedStyle(box).visibility;
          }) }),
          focus: (tabId, id) => chrome.scripting.executeScript({ target: { tabId }, args: [id], func: id => document.getElementById(id).focus() }),
          ensure: tabId => FsbDebuggerSessions.ensure(tabId).then(refusal => refusal && refusal.code),
          // Brings a new list and asks for the session in the moment Chrome ends it;
          // with takeOver as when an agent takes the tab over just then.
          async inThatMoment(tabId, takeOver) {
            if (takeOver) agentTabs.delete(tabId);
            const answer = new Promise(resolve => chrome.debugger.onDetach.addListener(function once() {
              chrome.debugger.onDetach.removeListener(once);
              resolve(takeOver ? FsbDebuggerSessions.retain(tabId).catch(() => {}) : __uat.ensure(tabId));
            }));
            await __uat.focus(tabId, 'other');
            await __uat.focus(tabId, 'user');
            await answer;
            agentTabs.add(tabId);
            return answer;
          },
          capture: tabId => chrome.debugger.sendCommand({ tabId }, 'Page.captureScreenshot').then(shot => shot.data.length > 100, error => error.message)
        };`
    });
    const passwords = extension('passwords', {
      content_scripts: [{ matches: ['http://127.0.0.1/*'], js: ['content.js'], run_at: 'document_start' }],
      web_accessible_resources: [{ matches: ['<all_urls>'], resources: ['list.html'] }]
    }, {
      'list.html': '<p>someone@example.com</p>',
      'content.js': `let box;
        const hide = () => { if (box) box.style.cssText = 'position:absolute;visibility:hidden;left:-9999px'; };
        document.addEventListener('focusin', ({ target }) => {
          if (target.id !== 'user') return hide();
          box?.remove();
          box = document.createElement('div');
          box.style.cssText = 'position:absolute;left:0;top:40px';
          const list = document.createElement('iframe');
          list.src = chrome.runtime.getURL('list.html');
          box.attachShadow({ mode: 'closed' }).append(list);
          document.body.append(box);
        });`
    });
    browserSocket = new WebSocketClient(fixture.browserDebuggerUrl);
    await new Promise(resolve => browserSocket.addEventListener('open', resolve, { once: true }));
    await cdp(browserSocket, 'Extensions.loadUnpacked', { path: passwords });
    const { id } = await cdp(browserSocket, 'Extensions.loadUnpacked', { path: fsb });
    // A page can take a while on a busy runner, so each state is waited for.
    const until = async (read, wanted, what) => {
      let last;
      for (let i = 0; i < 100; i++) {
        last = await read();
        if (JSON.stringify(last) === JSON.stringify(wanted)) return;
        await sleep(100);
      }
      assert.deepEqual(last, wanted, what);
    };
    let worker;
    await until(async () => {
      const targets = await (await fetch(`http://127.0.0.1:${fixture.port}/json`)).json();
      worker = targets.find(target => target.type === 'service_worker' && target.url.startsWith(`chrome-extension://${id}/`));
      return !!worker;
    }, true, 'the first extension\'s worker started');
    workerSocket = new WebSocketClient(worker.webSocketDebuggerUrl);
    await new Promise(resolve => workerSocket.addEventListener('open', resolve, { once: true }));
    await until(() => evaluate(workerSocket, 'typeof __uat'), 'object', 'its script ran');
    const uat = (name, ...args) => evaluate(workerSocket, `__uat.${name}(${args.map(value => JSON.stringify(value)).join(',')})`);

    const tab = await uat('open', `http://127.0.0.1:${server.address().port}/`);
    await until(() => uat('state', tab), { ready: false, list: 'visible' }, 'the list ends the session');
    assert.notEqual(await uat('capture', tab), true, 'Chrome takes no command from FSB now');
    assert.equal(await uat('ensure', tab), null);
    assert.equal(await uat('capture', tab), true);
    await sleep(500);
    assert.deepEqual(await uat('state', tab), { ready: true, list: 'none' }, 'the field that kept the focus brings no new list');

    // The password manager works on: a real focus brings its list again.
    await uat('focus', tab, 'other');
    await uat('focus', tab, 'user');
    await until(() => uat('state', tab), { ready: false, list: 'visible' }, 'the list is back');
    assert.equal(await uat('ensure', tab), null);

    // And FSB acts in the moment the list is on its way.
    assert.equal(await uat('inThatMoment', tab), null);
    await sleep(500);
    assert.deepEqual(await uat('state', tab), { ready: true, list: 'none' });
    assert.equal(await uat('capture', tab), true);

    // In front of the user a list that shows stays, and a closed one goes. A
    // session taken over in that moment looks good until it is used.
    await evaluate(workerSocket, `chrome.tabs.update(${tab}, { active: true })`);
    for (const takeOver of [false, true]) {
      assert.equal(await uat('inThatMoment', tab, takeOver), takeOver ? undefined : 'FOREIGN_EXTENSION_FRAME');
      await until(async () => /different extension/.test(await uat('capture', tab)), true, 'the list is there');
      assert.equal(await uat('ensure', tab), 'FOREIGN_EXTENSION_FRAME');
      assert.deepEqual(await uat('state', tab), { ready: false, list: 'visible' });
      await uat('focus', tab, 'other');
      await until(() => uat('state', tab), { ready: false, list: 'hidden' }, 'the list is closed');
      assert.equal(await uat('ensure', tab), null);
      assert.equal(await uat('capture', tab), true);
      assert.deepEqual(await uat('state', tab), { ready: true, list: 'none' });
    }
  } finally {
    workerSocket?.close(); browserSocket?.close();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await fixture.close();
    rmSync(folder, { recursive: true, force: true });
  }
});

// Pointer capture, popover stacking and centered width transitions require a
// real browser. Only the extension's storage, its worker and the text box's
// frame are simulated.
test('the live pill docks at six positions, opens into the bar and saves only completed user drags', { skip: !chrome }, async () => {
  const url = 'data:text/html,' + encodeURIComponent('<title>pill-placement</title><button>Page control</button>');
  const { ws, close } = await openFixture('pill-placement', url);
  const read = file => readFileSync(new URL('../extension/' + file, import.meta.url), 'utf8');
  const mouse = (type, x, y) => cdp(ws, 'Input.dispatchMouseEvent', {
    type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1
  });
  try {
    await cdp(ws, 'Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await evaluate(ws, `
      window.FSB = { _modules: {}, logger: console };
      const writes = [], messages = [];
      let initial, changed;
      window.chrome = {
        storage: {
          onChanged: { addListener(listener) { changed = listener; } },
          local: {
            get: () => new Promise(resolve => { initial = resolve; }),
            async set({ fsbPillPosition }) {
              writes.push(fsbPillPosition);
              changed({ fsbPillPosition: { newValue: fsbPillPosition } }, 'local');
            }
          }
        },
        runtime: {
          id: 'fixture',
          getURL: file => 'https://fsb.invalid/' + file,
          async sendMessage(message) { if (message.do !== 'token') messages.push(message.do || message.action); }
        }
      };
      function choose(value) { changed({ fsbPillPosition: { newValue: value } }, 'local'); }
      ${read('utils/pill-position.js')}
      ${read('content/pill-placement.js')}
      ${read('content/visual-feedback.js')}
      ${read('content/heads-up.js')}
      const pill = FSB.progressOverlay;
      pill.create();
      pill.update({ lifecycle: 'running', phase: 'acting', display: { detail: 'Checking the page' } });
      const { area, dock, preview } = pill.placement;
    `);
    assert.equal(await evaluate(ws, 'area.hidden'), true, 'first paint waits for storage');
    await evaluate(ws, "choose('bottom-center'); initial({ fsbPillPosition: 'top-left' });");
    assert.equal(await evaluate(ws, 'pill.placement.position'), 'bottom-center', 'a late initial read cannot undo a change');

    const rect = () => evaluate(ws, 'dock.getBoundingClientRect().toJSON()');
    for (const position of ['top-left', 'top-center', 'top-right', 'bottom-left', 'bottom-center', 'bottom-right']) {
      await evaluate(ws, `choose(${JSON.stringify(position)})`);
      const r = await rect();
      const a = await evaluate(ws, 'area.getBoundingClientRect().toJSON()');
      const [edge, side] = position.split('-');
      assert.ok(Math.abs(r[edge] - a[edge]) < 1, position);
      const dx = side === 'center' ? r.left + r.width / 2 - a.left - a.width / 2 : r[side] - a[side];
      assert.ok(Math.abs(dx) < 1, position);
    }
    await evaluate(ws, "area.style.setProperty('--pill-left', '74px'); choose('top-center');");
    const centered = await rect();
    const viewportWidth = await evaluate(ws, 'document.documentElement.clientWidth');
    assert.ok(Math.abs(centered.left + centered.width / 2 - viewportWidth / 2) < 1, 'uneven safe insets keep the viewport midpoint');
    await evaluate(ws, "area.style.removeProperty('--pill-left');");
    await evaluate(ws, "choose('broken');");
    assert.equal(await evaluate(ws, 'pill.placement.position'), 'bottom-center');

    await evaluate(ws, "choose('top-right');");
    const r = await rect();
    const x = r.x + 12, y = r.y + 16;
    await mouse('mousePressed', x, y);
    await mouse('mouseMoved', x - 5, y);
    assert.equal(await evaluate(ws, 'preview.hidden'), true);
    await mouse('mouseMoved', x - 6, y);
    assert.equal(await evaluate(ws, 'preview.hidden'), false);
    await cdp(ws, 'Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await mouse('mouseReleased', x - 6, y);
    assert.deepEqual(await evaluate(ws, 'writes'), []);

    await mouse('mousePressed', x, y);
    await mouse('mouseMoved', 20, r.bottom + 55);
    await evaluate(ws, 'pill.show()');
    const bottom = await evaluate(ws, 'innerHeight - 24');
    await mouse('mouseReleased', 18, bottom);
    assert.deepEqual(await evaluate(ws, 'writes'), ['bottom-left']);
    assert.equal(await evaluate(ws, 'preview.hidden'), true);

    // A press that is no drag opens the bar. The worker answers with its state.
    const at = await rect();
    await mouse('mousePressed', at.x + 12, at.y + 16);
    await mouse('mouseReleased', at.x + 12, at.y + 16);
    assert.deepEqual(await evaluate(ws, 'messages'), ['open']);
    assert.deepEqual(await evaluate(ws, 'writes'), ['bottom-left'], 'a press moves nothing');
    await evaluate(ws, "FSB.headsUp.apply({ open: 'steer', field: true, running: true, own: true, steerable: true, canAsk: true })");
    const buttons = () => evaluate(ws, `(() => {
      const body = pill.shadow.querySelector('.pl-body').getBoundingClientRect();
      return ['send', 'stop', 'history', 'panel'].map(name => {
        const r = pill.shadow.querySelector('.hu-' + name).getBoundingClientRect();
        return { name, x: r.x, y: r.y, width: r.width, height: r.height,
          inView: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight,
          clear: r.right <= body.left || r.left >= body.right, left: r.right <= body.left };
      });
    })()`);
    for (const position of ['top-left', 'top-center', 'top-right', 'bottom-left', 'bottom-center', 'bottom-right']) {
      await evaluate(ws, `choose(${JSON.stringify(position)})`);
      await sleep(50);
      const all = await buttons();
      for (const one of all) {
        assert.ok(one.inView && one.clear && one.width === 44 && one.height === 44,
          `${one.name} is a full 44px target beside the bar at ${position}: ${JSON.stringify(one)}`);
      }
      const side = position.split('-')[1];
      assert.deepEqual(all.map(one => one.left), side === 'center' ? [false, false, true, true] : Array(4).fill(side === 'right'),
        `the buttons are on the inner side at ${position}`);
      assert.equal(new Set(all.map(one => Math.round(one.x))).size, 4, `no two buttons share a place at ${position}`);
    }
    const stop = (await buttons()).find(one => one.name === 'stop');
    await mouse('mousePressed', stop.x + stop.width / 2, stop.y + stop.height / 2);
    await mouse('mouseReleased', stop.x + stop.width / 2, stop.y + stop.height / 2);
    assert.deepEqual(await evaluate(ws, 'messages'), ['open', 'stop']);
    await evaluate(ws, "pill.shadow.querySelector('.hu-stop').click()");
    assert.deepEqual(await evaluate(ws, 'messages'), ['open', 'stop'], 'a click made up by a script does nothing');

    // Use the service worker's actual routing wrapper around a native click
    // at Stop's coordinates. The document under the pill should receive it.
    const background = read('background.js');
    const start = background.indexOf('async function withPagePointerInput(');
    const end = background.indexOf('async function runLegacyCdpMessageWithLease(', start);
    const route = vm.runInNewContext(background.slice(start, end) + '\nwithPagePointerInput', {
      chrome: { scripting: { executeScript: async ({ func, args }) => [{
        documentId: 'fixture', result: await evaluate(ws, `(${func})(...${JSON.stringify(args)})`)
      }] } }
    });
    await evaluate(ws, `
      const pageButton = document.querySelector('button');
      pageButton.style.cssText = 'position:fixed;inset:0;width:100%;height:100%';
      let pageClicks = 0;
      pageButton.addEventListener('click', () => pageClicks++);
    `);
    await route(1, 'cdpClickAt', async () => {
      await mouse('mousePressed', stop.x + stop.width / 2, stop.y + stop.height / 2);
      await mouse('mouseReleased', stop.x + stop.width / 2, stop.y + stop.height / 2);
    });
    assert.equal(await evaluate(ws, 'pageClicks'), 1);
    assert.deepEqual(await evaluate(ws, 'messages'), ['open', 'stop']);
    await assert.rejects(route(1, 'cdpDrag', async () => { throw new Error('interrupted'); }), /interrupted/);
    assert.equal(await evaluate(ws, 'getComputedStyle(dock).pointerEvents'), 'auto');

    // A click on the page itself closes the bar.
    await mouse('mousePressed', 5, 300);
    await mouse('mouseReleased', 5, 300);
    assert.deepEqual(await evaluate(ws, 'messages'), ['open', 'stop', 'close']);

    // A page's modal dialog makes everything outside it dead to the mouse, so
    // the bar moves into it, with its frames as they were, and back out again.
    const pressStop = async () => {
      const one = (await buttons()).find(({ name }) => name === 'stop');
      await mouse('mousePressed', one.x + 22, one.y + 22);
      await mouse('mouseReleased', one.x + 22, one.y + 22);
    };
    await evaluate(ws, `
      messages.length = 0;
      const frame = pill.shadow.querySelector('iframe');
      let loads = 0;
      frame.addEventListener('load', () => loads++);
      const modal = document.body.appendChild(document.createElement('dialog'));
      modal.append('Sign in');
      modal.showModal();
    `);
    await sleep(700);
    assert.equal(await evaluate(ws, 'pill.host.parentNode === modal'), true, 'the bar is in the dialog');
    await pressStop();
    assert.deepEqual(await evaluate(ws, 'messages'), ['stop'], 'Stop works over a modal dialog');
    assert.equal(await evaluate(ws, "loads === 0 || !('moveBefore' in Element.prototype)"), true, 'the text box is not loaded again');
    await evaluate(ws, 'modal.close()');
    await sleep(700);
    assert.equal(await evaluate(ws, 'pill.host.parentNode === document.documentElement'), true, 'and it goes back');
    await evaluate(ws, 'modal.showModal()');
    await sleep(700);
    await evaluate(ws, 'modal.remove()');
    await sleep(700);
    assert.equal(await evaluate(ws, 'pill.host.parentNode === document.documentElement'), true, 'a dialog that goes does not take the bar with it');
    await pressStop();
    assert.deepEqual(await evaluate(ws, 'messages'), ['stop', 'stop']);

    await cdp(ws, 'Emulation.setDeviceMetricsOverride', { width: 480, height: 600, deviceScaleFactor: 1, mobile: false });
    for (const position of ['bottom-center', 'bottom-right']) {
      await evaluate(ws, `choose(${JSON.stringify(position)}); pill._render();`);
      await sleep(50);
      for (const one of await buttons()) {
        assert.ok(one.inView && one.clear && one.width === 44, `${one.name} stays in a narrow window at ${position}: ${JSON.stringify(one)}`);
      }
    }
  } finally {
    await close();
  }
});

test('the viewport glow follows reduced motion while it is visible', { skip: !chrome }, async () => {
  const url = 'data:text/html,' + encodeURIComponent('<title>viewport-glow-motion</title><main>Test page</main>');
  const { ws, close } = await openFixture('viewport-glow-motion', url);
  const motion = value => cdp(ws, 'Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value }]
  });
  const snapshot = () => evaluate(ws, `new Promise(resolve => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve({
      running: glow._rafId !== null,
      bead: Object.values(glow._bars).map(bar => bar.style.opacity === '0' ? '' : bar.style.background)
    })));
  })`);
  try {
    await motion('reduce');
    await evaluate(ws, `
      window.FSB = { _modules: {}, logger: console };
      ${readFileSync(new URL('../extension/content/visual-feedback.js', import.meta.url), 'utf8')}
      const glow = FSB.viewportGlow;
      glow.show('acting');
    `);
    const still = await snapshot();
    assert.equal(still.running, false, 'opening with reduced motion schedules no animation');
    assert.ok(still.bead.some(Boolean), 'the static glow still shows a bead');
    assert.deepEqual(await snapshot(), still);

    await motion('no-preference');
    const moving = await snapshot();
    assert.equal(moving.running, true, 'animation resumes when normal motion is enabled');
    assert.notDeepEqual((await snapshot()).bead, moving.bead);

    await motion('reduce');
    assert.deepEqual(await snapshot(), still, 'turning on reduced motion stops the active animation');
    await evaluate(ws, 'glow.destroy();');
    await motion('no-preference');
    assert.equal(await evaluate(ws, 'glow._rafId'), null, 'a dismissed glow cannot resume');
  } finally {
    await close();
  }
});
