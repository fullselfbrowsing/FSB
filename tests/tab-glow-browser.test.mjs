// The glow on a tab (extension/content/tab-glow.js) in a real, headless Chrome:
// what tests/tab-glow.test.js can only pretend. The script runs in a world of
// its own, as a content script does, on pages of a local server, with another
// tab in front. DevTools' own list of tabs says which icon Chrome shows.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { after, before, test } from 'node:test';

const require = createRequire(import.meta.url);
// Node 20 has no global WebSocket; reuse the mcp package's ws client there.
const WebSocketClient = globalThis.WebSocket ?? require('../mcp/node_modules/ws');
const read = (path) => readFileSync(new URL('../' + path, import.meta.url));

const chrome = [process.env.FSB_CHROME_BIN,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium'].find((value) => value && existsSync(value));
const skip = chrome ? false : 'no Chrome here';

const ICON = read('extension/assets/icon48.png');
const BLUE = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" fill="#0000ff"/></svg>';
const SOURCE = read('extension/content/tab-glow.js').toString();
// What watches the page while an agent acts on it, for its change report.
const HARVEST = ((source) => ['_fsbHarvestStartInPage', '_fsbHarvestStopInPage'].map((name) => {
  const from = source.indexOf(`function ${name}(`);
  return source.slice(from, source.indexOf('\n}\n', from) + 2);
}).join('\n'))(read('extension/ws/mcp-tool-dispatcher.js').toString());

let server;     // the site
let other;      // another site, whose icons allow no reading unless asked for /open.svg
let browser;

const listen = (handler) => new Promise((resolve) => {
  const made = createServer(handler);
  made.listen(0, '127.0.0.1', () => resolve(made));
});
const at = (made, path) => `http://127.0.0.1:${made.address().port}${path}`;

function serve(request, response) {
  const { pathname } = new URL(request.url, 'http://x');
  if (pathname.endsWith('.svg')) {
    response.writeHead(200, Object.assign({ 'content-type': 'image/svg+xml' }, pathname === '/open.svg' ? { 'access-control-allow-origin': '*' } : {}));
    response.end(BLUE);
    return;
  }
  if (pathname === '/favicon.ico' || pathname === '/fsb.png') {
    response.writeHead(200, { 'content-type': 'image/png' });
    response.end(ICON);
    return;
  }
  if (pathname === '/slow') {   // a page that takes as long to come as most do
    setTimeout(() => { response.writeHead(200, { 'content-type': 'text/html' }); response.end('<!doctype html><title>/slow</title>'); }, 600);
    return;
  }
  const head = {
    '/sized': '<link rel="icon" type="image/svg+xml" sizes="any" href="/blue.svg"><link rel="icon" sizes="16x16" href="/fsb.png">',
    '/none': '',
    '/strict': '<link rel="icon" type="image/svg+xml" href="/blue.svg">',
    '/closed': `<link rel="icon" type="image/svg+xml" href="${other ? at(other, '/closed.svg') : ''}">`,
    '/open': `<link rel="icon" type="image/svg+xml" href="${other ? at(other, '/open.svg') : ''}">`
  }[pathname] ?? '';
  response.writeHead(200, Object.assign({ 'content-type': 'text/html' }, pathname === '/strict' ? { 'content-security-policy': "default-src 'self'" } : {}));
  response.end(`<!doctype html><html><head><title>${pathname}</title>${head}</head><body>x</body></html>`);
}

async function launch() {
  const profile = mkdtempSync(join(tmpdir(), 'fsb-tab-glow-'));
  const child = spawn(chrome, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--use-mock-keychain',
    '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-8192); });
  // Cold Chrome startup can exceed ten seconds on shared CI runners.
  const deadline = Date.now() + 30000;
  let port = 0;
  while (!port && Date.now() < deadline) {
    const file = join(profile, 'DevToolsActivePort');
    if (existsSync(file)) port = Number(readFileSync(file, 'utf8').split('\n')[0]) || 0;
    if (!port) await sleep(100);
  }
  assert.ok(port, `Chrome debugging port did not open within 30 seconds: ${stderr}`);
  const { webSocketDebuggerUrl } = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  const ws = new WebSocketClient(webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  const waiting = new Map();
  let nextId = 1;
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    const wait = waiting.get(message.id);
    if (!wait) return;
    waiting.delete(message.id);
    if (message.error) wait.reject(new Error(message.error.message)); else wait.resolve(message.result);
  });
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const id = nextId++;
    waiting.set(id, { resolve, reject });
    ws.send(JSON.stringify(Object.assign({ id, method, params }, sessionId ? { sessionId } : {})));
  });
  const close = async () => {
    ws.close();
    const exited = child.exitCode !== null || child.signalCode !== null ? Promise.resolve() : new Promise((resolve) => child.once('exit', resolve));
    child.kill('SIGTERM');
    await Promise.race([exited, sleep(5000)]);
    // A leftover temp profile must not fail the run: helpers can outlive the browser.
    for (let attempt = 1; attempt <= 10; attempt += 1) {
      try { rmSync(profile, { recursive: true, force: true, maxRetries: 2, retryDelay: 100 }); return; } catch (error) {
        if (attempt === 10) console.warn(`Left Chrome test profile ${profile}: ${error.code}`); else await sleep(500);
      }
    }
  };
  const shown = async (targetId) => { const tab = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((one) => one.id === targetId) || {}; return { url: tab.url || '', icon: tab.faviconUrl || '' }; };
  const icon = async (targetId) => (await shown(targetId)).icon;
  return { send, close, icon, shown };
}

async function until(what, ask) {
  let last;
  for (let i = 0; i < 100; i += 1) {
    last = await ask();
    if (last) return last;
    await sleep(100);
  }
  assert.fail(what);
}

// A page of the site with the script in it, behind another tab.
async function behind(path) {
  const { targetId } = await browser.send('Target.createTarget', { url: at(server, path) });
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (method, params) => browser.send(method, params, sessionId);
  await until('the page loads', async () => (await send('Runtime.evaluate', { expression: `document.readyState === 'complete' && location.pathname === ${JSON.stringify(path)}`, returnByValue: true })).result.value);
  const { frameTree } = await send('Page.getFrameTree');
  const { executionContextId } = await send('Page.createIsolatedWorld', { frameId: frameTree.frame.id, worldName: 'fsb' });
  const run = async (expression, page) => {
    const result = await send('Runtime.evaluate', Object.assign({ expression, awaitPromise: true, returnByValue: true }, page ? {} : { contextId: executionContextId }));
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  };
  await run(`window.FSB = {}; window.chrome = { runtime: { id: 'x', getURL: () => ${JSON.stringify(at(server, '/fsb.png'))} } }; ${SOURCE}; true`);
  const first = await browser.send('Target.createTarget', { url: 'about:blank' });
  await browser.send('Target.activateTarget', { targetId: first.targetId });
  await until('the page is behind another tab', () => run(`document.visibilityState === 'hidden'`));
  return {
    run,
    page: (expression) => run(expression, true),
    icon: () => browser.icon(targetId),
    shown: () => browser.shown(targetId),
    front: () => browser.send('Target.activateTarget', { targetId }),
    links: () => run(`Array.from(document.querySelectorAll('link')).map((el) => el.getAttribute('rel') + ' ' + el.getAttribute('href').slice(0, 14))`),
    // What the visibility lease does to a tab an agent works in (utils/visibility-lease.js).
    lease: (enabled) => send('Emulation.setFocusEmulationEnabled', { enabled }),
    glow: async (kind, id = '', away = false) => { await run(`FSB.tabGlow.set(${JSON.stringify(kind)}, ${JSON.stringify(id)}, ${away})`); if (kind) await until('the mark shows', () => run('FSB.tabGlow.shown()')); },
    // The colours of a frame: its middle, a point inside the 24px icon by its corner, a point in the margin above the icon, and the picture's corner.
    look: (which = 'bright') => run(`(async () => {
      const image = new Image(); image.src = FSB.tabGlow.frames()[${JSON.stringify(which)}]; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
      const c = canvas.getContext('2d'); c.drawImage(image, 0, 0);
      const px = (x, y) => Array.from(c.getImageData(x, y, 1, 1).data);
      return { size: [image.width, image.height], middle: px(16, 16), inside: px(6, 6), margin: px(16, 2), corner: px(0, 0) };
    })()`)
  };
}

before(async () => {
  if (!chrome) return;
  other = await listen(serve);
  server = await listen(serve);
  browser = await launch();
});

after(async () => {
  await browser?.close();
  server?.close();
  other?.close();
});

test('the tab shows the site\'s icon in orange with its glow, over icons that name their sizes, and the site\'s icon again after', { skip }, async () => {
  const tab = await behind('/sized');
  const before = await until('the site\'s icon shows', tab.icon);
  assert.match(before, /blue\.svg$/);
  await tab.glow('working');
  await until('Chrome shows our picture', async () => (await tab.icon()).startsWith('data:image/png'));
  const bright = await tab.look();
  assert.deepEqual([bright.size, bright.middle, bright.inside], [[32, 32], [255, 140, 0, 255], [255, 140, 0, 255]], 'the site\'s blue icon, 24px of the picture, in the accent');
  const [r, g, b, a] = bright.margin;
  assert.ok(a > 20 && a < 200 && r > 225 && g > 110 && g < 170 && b < 40, `an orange glow in the margin, fading out: ${JSON.stringify(bright)}`);
  assert.ok(bright.corner[3] < a / 2, `and gone by the picture's corner: ${JSON.stringify(bright)}`);
  const dim = await tab.look('dim');
  assert.deepEqual([dim.middle, dim.inside, dim.margin[3]], [[0, 0, 255, 255], [0, 0, 255, 255], 0], 'the low one is the site\'s own icon, the same size, with no glow');
  await tab.glow(null);
  await until('the site\'s icon is back', async () => /blue\.svg$/.test(await tab.icon()));
  assert.deepEqual(await tab.links(), ['icon /blue.svg', 'icon /fsb.png']);
});

test('the tab in front is marked too, and has its own icon again when the work is over', { skip }, async () => {
  const tab = await behind('/sized');
  await tab.front();
  await until('the page is before the user', () => tab.run(`document.visibilityState === 'visible'`));
  await tab.glow('working');
  await until('Chrome shows our picture', async () => (await tab.icon()).startsWith('data:image/png'));
  const first = await tab.icon();
  await until('and the other one', async () => (await tab.icon()).startsWith('data:image/png') && (await tab.icon()) !== first);
  await tab.run(`FSB.tabGlow.set('answer', 'one', false)`);   // the user is here to see it
  await until('the site\'s icon is back', async () => /blue\.svg$/.test(await tab.icon()));
  assert.deepEqual(await tab.links(), ['icon /blue.svg', 'icon /fsb.png']);
});

test('tabs that are marked at different times change their icons together', { skip }, async () => {
  const tabs = [];
  for (const path of ['/sized', '/open', '/none']) {
    const tab = await behind(path);
    await tab.lease(true);   // as a tab an agent works in
    await until('Chrome tells the page that it is visible', () => tab.run(`document.visibilityState === 'visible'`));
    tabs.push(tab);
  }
  const ahead = tabs[1];
  await ahead.front();
  for (const tab of tabs) {
    await tab.glow('working', '', tab !== ahead);
    await tab.run(`window.beats = []; new MutationObserver(() => {
      const href = document.querySelector('[data-fsb-overlay]').getAttribute('href');
      beats.push([Date.now(), href === FSB.tabGlow.frames().bright]);
    }).observe(document.querySelector('[data-fsb-overlay]'), { attributes: true, attributeFilter: ['href'] }); true`);
    await sleep(430);
  }
  await sleep(4000);
  const all = (await Promise.all(tabs.map((tab) => tab.run('beats')))).map((beats) => beats.map(([at, bright]) => ({ beat: Math.round(at / 1200), off: at - Math.round(at / 1200) * 1200, bright })));
  for (const beats of all) assert.ok(beats.length >= 3, `each takes turns: ${JSON.stringify(all)}`);
  for (const { beat, off, bright } of all.flat()) {
    assert.equal(bright, beat % 2 === 0, `the time of day says which picture is due: ${JSON.stringify(all)}`);
    // macOS holds the timers of a tab behind back by up to 200 ms, and a loaded machine may add to
    // that. Tabs that each count from their own start would be 430 ms apart.
    assert.ok(off >= 0 && off < 400, `and when: ${JSON.stringify(all)}`);
  }
  for (const { off } of all[1]) assert.ok(off >= 100, `the tab in front leaves the others time for the same redraw: ${JSON.stringify(all)}`);
});

// A tab that Chrome wakes once a minute has the same picture due each time, and gets the other one first (tick).
test('a hidden tab whose due picture is up already changes its icon, and never shows the other one', { skip }, async () => {
  const tab = await behind('/sized');
  await tab.run(`Date.now = () => 1800000001100; true`);   // the time stands still, 100 ms before a beat: one comes every 100 ms
  await tab.glow('working');
  await until('Chrome shows our picture', async () => (await tab.icon()).startsWith('data:image/png'));
  await tab.run(`window.writes = 0; new MutationObserver((records) => { writes += records.length; }).observe(document.querySelector('[data-fsb-overlay]'), { attributes: true, attributeFilter: ['href'] }); true`);
  const due = await tab.run('FSB.tabGlow.frames().bright');
  await until('the other one and back, at three beats', async () => {
    for (let i = 0; i < 10; i += 1) {
      assert.equal(await tab.icon(), due);
      await sleep(20);
    }
    return await tab.run('writes') >= 6;
  });
});

test('Chrome shows the page\'s own icon again before the next page comes, for the history to keep', { skip }, async () => {
  const tab = await behind('/sized');
  await tab.front();
  await tab.glow('working');
  await until('Chrome shows our picture', async () => (await tab.icon()).startsWith('data:image/png'));
  await tab.page(`location.href = '/slow'; true`);
  let last = '';
  for (let i = 0; i < 40; i += 1) {
    const now = await tab.shown();
    if (now.url.endsWith('/slow')) break;
    last = now.icon;
    await sleep(20);
  }
  assert.match(last, /blue\.svg$/, 'the last icon Chrome had for the page that was left');
});

test('a page that swaps its icon links behind the user\'s back shows its new icon after', { skip }, async () => {
  const tab = await behind('/sized');
  await tab.glow('working');
  await until('Chrome shows our picture', async () => (await tab.icon()).startsWith('data:image/png'));
  // As a site does that goes to another page of its own without loading it.
  const swap = (link) => tab.page(`document.querySelectorAll('link:not([data-fsb-overlay])').forEach((el) => el.remove()); document.head.insertAdjacentHTML('afterbegin', '<link rel="icon" ${link}>')`);
  await swap('type="image/svg+xml" sizes="any" href="/new.svg"');
  await until('the mark is drawn from the new one', () => tab.run(`/new\\.svg$/.test(FSB.tabGlow.frames()?.from || '')`));
  await until('and Chrome shows it', async () => (await tab.icon()).startsWith('data:image/png'));
  await swap('href="/fsb.png"');   // names no size, so Chrome keeps our picture, the later one
  await tab.glow(null);   // before the script has seen that one
  await until('the page\'s last icon shows', async () => /fsb\.png$/.test(await tab.icon()));
  assert.deepEqual(await tab.links(), ['icon /fsb.png']);
});

test('a tab the agent keeps rendering shows the mark behind another tab', { skip }, async () => {
  const tab = await behind('/sized');
  await tab.lease(true);
  await until('Chrome tells the page that it is visible', () => tab.run(`document.visibilityState === 'visible'`));
  await tab.glow('working', '', true);
  await until('Chrome shows our picture', async () => (await tab.icon()).startsWith('data:image/png'));
  await tab.glow('answer', 'one', true);
  assert.equal(await tab.run('FSB.tabGlow.shown()'), true, 'the page alone would take the answer for seen');
  await tab.lease(false);
  await until('the page is let go', () => tab.run(`document.visibilityState === 'hidden'`));
  assert.equal(await tab.run('FSB.tabGlow.shown()'), true, 'the answer is still marked');
  await tab.front();
  await until('the page is before the user', () => tab.run(`document.visibilityState === 'visible'`));
  await tab.run(`FSB.tabGlow.set('answer', 'one', false)`);
  await until('the site\'s icon is back', async () => /blue\.svg$/.test(await tab.icon()));
});

test('an icon the page writes to our link is the one Chrome shows after', { skip }, async () => {
  const tab = await behind('/open');
  await tab.glow('working');
  await until('Chrome shows our picture', async () => (await tab.icon()).startsWith('data:image/png'));
  await tab.page(`document.querySelector("link[rel~='icon']").href = '/fsb.png'`);
  await tab.glow(null);
  await until('the page\'s new icon shows', async () => /fsb\.png$/.test(await tab.icon()));
});

test('an agent\'s change report holds what the page did, and nothing of the mark', { skip }, async () => {
  const tab = await behind('/sized');
  await tab.run(`${HARVEST}; Object.assign(window, { start: _fsbHarvestStartInPage, stop: _fsbHarvestStopInPage }); true`);
  const report = async (work) => {
    assert.equal(await tab.run(`start(null, 'a', Date.now() + 5000).ok`), true);
    await work();
    return tab.run(`(() => { const { mutations, mutation_count } = stop('a'); return { count: mutation_count, what: mutations.map((one) => one.type + ' ' + (one.attributeName || '') + ' ' + one.target.tagName) }; })()`);
  };
  const quiet = await report(async () => {
    await tab.glow('working');
    await until('Chrome shows our picture', async () => (await tab.icon()).startsWith('data:image/png'));
    const first = await tab.icon();
    await until('and the other one', async () => (await tab.icon()) !== first);
    await tab.glow(null);
    await until('the site\'s icon is back', async () => /blue\.svg$/.test(await tab.icon()));
  });
  assert.deepEqual(quiet, { count: 0, what: [] });
  const busy = await report(async () => {
    await tab.glow('working');
    await tab.page(`document.body.className = 'open'; document.querySelector('link:not([data-fsb-overlay])').setAttribute('href', '/new.svg')`);
    await until('the mark is drawn from the new icon', () => tab.run(`/new\\.svg$/.test(FSB.tabGlow.frames()?.from || '')`));
  });
  assert.deepEqual(busy, { count: 2, what: ['attributes class BODY', 'attributes href LINK'] });
});

test('a page that names no icon goes back to the site\'s favicon.ico', { skip }, async () => {
  const tab = await behind('/none');
  await tab.glow('working');
  await until('Chrome shows our picture', async () => (await tab.icon()).startsWith('data:image/png'));
  await tab.glow(null);
  await until('the site\'s icon is back', async () => /favicon\.ico$/.test(await tab.icon()));
});

test('a page whose policy takes no data: pictures shows FSB\'s icon', { skip }, async () => {
  const tab = await behind('/strict');
  await tab.glow('working');
  await until('Chrome shows FSB\'s icon', async () => /fsb\.png$/.test(await tab.icon()));
});

test('another site\'s icon is drawn only where the page may read it', { skip }, async () => {
  const open = await behind('/open');
  await open.glow('answer', 'one');
  assert.deepEqual([(await open.look()).inside, (await open.look('dim')).middle], [[255, 140, 0, 255], [0, 0, 255, 255]], 'it allows reading: its icon in orange, and as it is for the low one');
  const closed = await behind('/closed');
  await closed.glow('answer', 'one');
  const dot = await closed.look();
  assert.ok(dot.middle.join() === '255,140,0,255' && dot.inside[3] < 20, `it does not: a dot, with nothing of the icon's square: ${JSON.stringify(dot)}`);
  const faint = (await closed.look('dim')).middle[3];
  assert.ok(Math.abs(faint - 115) <= 3, `which dims to 45% for its low one: ${faint}`);
});
