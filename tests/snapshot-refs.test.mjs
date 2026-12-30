// Real-Chrome checks for the read tools (#204, #208, #209, #223). The page loads the
// content scripts FSB injects, in the order background.js lists them, and
// messages reach messaging.js's own listeners, so the snapshot, ref
// resolution, page reading and readiness paths run unmodified.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { after, before, beforeEach, test } from 'node:test';

const require = createRequire(import.meta.url);
// Node 20 has no global WebSocket; reuse the mcp package's ws client there.
const WebSocketClient = globalThis.WebSocket ?? require('../mcp/node_modules/ws');
const { readWorkerSource } = require('./helpers/worker-source.js');

const chrome = [process.env.FSB_CHROME_BIN,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium'].find(value => value && existsSync(value));
const fixture = new URL('./fixtures/read-tools.html', import.meta.url).href;
const layout = new URL('./fixtures/read-layout.html', import.meta.url).href;
const extensionRoot = new URL('../extension/', import.meta.url);
const background = readWorkerSource();
const contentScripts = [...background.match(/const CONTENT_SCRIPT_FILES = \[([\s\S]*?)\];/)[1]
  .matchAll(/'([^']+\.js)'/g)].map(match => readFileSync(new URL(match[1], extensionRoot), 'utf8'));

let browser = null;

async function launch() {
  const profile = mkdtempSync(join(tmpdir(), 'fsb-read-tools-'));
  const child = spawn(chrome, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--use-mock-keychain',
    '--remote-debugging-port=0', '--window-size=1000,700', `--user-data-dir=${profile}`, fixture
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-8192); });
  let port;
  // Cold Chrome startup can exceed ten seconds on shared CI runners.
  const deadline = Date.now() + 30000;
  while (!port && Date.now() < deadline) {
    const portFile = join(profile, 'DevToolsActivePort');
    if (existsSync(portFile)) {
      const candidate = Number(readFileSync(portFile, 'utf8').split('\n')[0]);
      if (Number.isInteger(candidate) && candidate > 0) port = candidate;
    }
    if (!port) await sleep(100);
  }
  assert.ok(port, `Chrome debugging port did not open within 30 seconds: ${stderr}`);
  let target;
  for (let i = 0; i < 100 && !target; i++) {
    const pages = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    target = pages.find(page => page.type === 'page' && page.url.includes('read-tools'));
    if (!target) await sleep(100);
  }
  assert.ok(target, 'fixture tab opened');
  const ws = new WebSocketClient(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  let nextId = 1;
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = nextId++;
    const listener = event => {
      const message = JSON.parse(event.data);
      if (message.id !== id) return;
      ws.removeEventListener('message', listener);
      if (message.error) reject(new Error(message.error.message));
      else resolve(message.result);
    };
    ws.addEventListener('message', listener);
    ws.send(JSON.stringify({ id, method, params }));
  });
  const close = async () => {
    ws.close();
    const exited = child.exitCode !== null || child.signalCode !== null
      ? Promise.resolve()
      : new Promise(resolve => child.once('exit', resolve));
    child.kill('SIGTERM');
    await Promise.race([exited, sleep(5000)]);
    // Linux helper processes can briefly outlive the browser and keep writing
    // the profile; a leftover temp profile must not fail the run.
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
  return { send, close };
}

async function evaluate(expression) {
  const result = await browser.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  }
  return result.result?.value;
}

const fsbSend = request => evaluate(`fsbSend(${JSON.stringify(request)})`);
const snapshot = () => fsbSend({ action: 'getMarkdownSnapshot', options: {} });
const refFor = (markdown, pattern) => (markdown.match(new RegExp('`(e\\d+): ' + pattern)) || [])[1];

before(async () => {
  if (chrome) browser = await launch();
});

after(async () => {
  await browser?.close();
});

// prepare: an expression run in the page before the content scripts load.
async function openPage(url, prepare) {
  await browser.send('Page.navigate', { url });
  for (let i = 0; i < 100; i++) {
    if (await evaluate(`document.readyState === 'complete' && !!window.fsbSend`).catch(() => false)) break;
    await sleep(100);
  }
  if (prepare) await evaluate(prepare);
  for (const source of contentScripts) await evaluate(`${source}\n;0`);
  assert.equal(await evaluate(`window.__fsbListeners.length > 0 && !!window.FSB?.tools`), true,
    'content scripts loaded');
}

beforeEach(async () => {
  if (browser) await openPage(fixture);
});

test('#208 the snapshot lists a field wrapped in its label', { skip: !chrome }, async () => {
  const { markdownSnapshot } = await snapshot();
  assert.ok(refFor(markdownSnapshot, 'textbox "Your name"'), markdownSnapshot);
});

test('the snapshot names the focused element and shortens a long name', { skip: !chrome }, async () => {
  const longName = 'Subscribe to the weekly newsletter about browsers, agents and the open web';
  await evaluate(`(() => {
    const button = document.createElement('button');
    button.setAttribute('aria-label', ${JSON.stringify(longName)});
    button.textContent = 'Subscribe';
    document.body.prepend(button);
    document.querySelector('#name').focus();
  })()`);
  const { markdownSnapshot } = await snapshot();
  const nameRef = refFor(markdownSnapshot, 'textbox "Your name"');
  assert.ok(nameRef, markdownSnapshot);
  const header = markdownSnapshot.split('\n').find((line) => line.startsWith('> URL: ')) || '';
  assert.ok(header.endsWith(` | Focus: ${nameRef}`), markdownSnapshot);
  assert.ok(markdownSnapshot.includes(`button "${longName.substring(0, 57)}..."`), markdownSnapshot);
});

test('#208 the snapshot still lists elements after get_dom_snapshot stamps them', { skip: !chrome }, async () => {
  await fsbSend({ action: 'getDOM', options: {} });
  assert.equal(await evaluate(`document.querySelector('#name').hasAttribute('data-fsb-id')`), true,
    'get_dom_snapshot stamped the field');
  const { markdownSnapshot } = await snapshot();
  assert.ok(refFor(markdownSnapshot, 'textbox "Your name"'), markdownSnapshot);
  assert.ok(refFor(markdownSnapshot, 'button "Place order"'), markdownSnapshot);
});

test('#208 a snapshot ref passed as the selector types into the field', { skip: !chrome }, async () => {
  const ref = refFor((await snapshot()).markdownSnapshot, 'textbox "Your name"');
  const result = await fsbSend({ action: 'executeAction', tool: 'type', params: { selector: ref, text: 'Ada' } });
  assert.equal(result.success, true, JSON.stringify(result));
  assert.equal(await evaluate(`document.querySelector('#name').value`), 'Ada');
});

test('#208 a snapshot ref passed as the selector clicks', { skip: !chrome }, async () => {
  const ref = refFor((await snapshot()).markdownSnapshot, 'button "Place order"');
  const result = await fsbSend({ action: 'executeAction', tool: 'click', params: { selector: ref.toUpperCase() } });
  assert.equal(result.success, true, JSON.stringify(result));
  assert.equal(await evaluate('placeClicks'), 1);
});

test('a page overlay stamped by get_dom_snapshot still covers the element under it', { skip: !chrome }, async () => {
  // The stamp is what get_dom_snapshot leaves on the elements it reports.
  await evaluate(`document.querySelector('#cover').setAttribute('data-fsb-id', 'e9')`);
  const actionable = await evaluate(`JSON.stringify(FSB.isElementActionable(document.querySelector('#covered')))`);
  assert.deepEqual(JSON.parse(actionable).reasons.includes('obscured'), true, actionable);
  const receives = JSON.parse(await evaluate(`JSON.stringify(FSB.checkElementReceivesEvents(document.querySelector('#covered')))`));
  assert.equal(receives.passed, false, JSON.stringify(receives));
  assert.match(receives.obscuredBy || '', /^span#cover/);
});

test('#208 the snapshot says when it left elements out', { skip: !chrome }, async () => {
  const small = await snapshot();
  assert.equal(small.truncated, false);
  assert.equal(small.totalElements, small.elementCount);
  await evaluate(`(() => {
    const box = document.createElement('div');
    box.id = 'many';
    for (let i = 1; i <= 70; i++) {
      const button = document.createElement('button');
      button.textContent = 'Option ' + i;
      box.appendChild(button);
    }
    document.body.insertBefore(box, document.querySelector('.tall'));
  })()`);
  const big = await snapshot();
  assert.equal(big.truncated, true, JSON.stringify({ ...big, markdownSnapshot: undefined }));
  assert.equal(big.elementCount, 50);
  assert.ok(big.totalElements >= small.totalElements + 70, `totalElements ${big.totalElements}`);
});

// A web component that attaches its open shadow root after the page loaded
// (no DOM mutation announces that). The snapshot lists what is inside it, its
// refs and plain selectors reach it, and reads include its text and the text
// it shows through a slot.
test('a web component attached after load is listed, reachable and read', { skip: !chrome }, async () => {
  const before = await snapshot();
  assert.equal(refFor(before.markdownSnapshot, 'textbox "Shadow name"'), undefined);
  await evaluate(`(() => {
    customElements.define('late-form', class extends HTMLElement {});
    const host = document.createElement('late-form');
    host.innerHTML = '<span slot="note">Slotted note text</span>';
    document.body.insertBefore(host, document.querySelector('.tall'));
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = '<p id="shadow-status">Shadow heading text</p>'
      + '<input id="shadow-name" aria-label="Shadow name">'
      + '<button id="shadow-go">Shadow go</button><slot name="note"></slot>';
    window.shadowClicks = 0;
    root.getElementById('shadow-go').addEventListener('click', () => {
      window.shadowClicks++;
      root.getElementById('shadow-status').textContent = 'Shadow clicked: the order is on its way';
    });
  })()`);
  const inner = id => `document.querySelector('late-form').shadowRoot.getElementById('${id}')`;

  const { markdownSnapshot } = await snapshot();
  const nameRef = refFor(markdownSnapshot, 'textbox "Shadow name"');
  const goRef = refFor(markdownSnapshot, 'button "Shadow go"');
  assert.ok(nameRef && goRef, markdownSnapshot);
  assert.match(markdownSnapshot, /Shadow heading text/);
  assert.match(markdownSnapshot, /Slotted note text/);

  const typed = await fsbSend({ action: 'executeAction', tool: 'type', params: { selector: nameRef, text: 'Ada' } });
  assert.equal(typed.success, true, JSON.stringify(typed));
  assert.equal(await evaluate(`${inner('shadow-name')}.value`), 'Ada');
  const clicked = await fsbSend({ action: 'executeAction', tool: 'click', params: { selector: goRef } });
  assert.equal(clicked.success, true, JSON.stringify(clicked));
  assert.equal(await evaluate('shadowClicks'), 1);

  const plain = await fsbSend({ action: 'executeAction', tool: 'type', params: { selector: '#shadow-name', text: 'Grace', clear_first: true } });
  assert.equal(plain.success, true, JSON.stringify(plain));
  assert.equal(await evaluate(`${inner('shadow-name')}.value`), 'Grace');

  const read = await fsbSend({ action: 'readPage', params: { full: true } });
  assert.match(read.text, /Shadow clicked/);
  assert.match(read.text, /Slotted note text/);
});

test('#204 a default read on a tall page says it read the screen; full reads the rest', { skip: !chrome }, async () => {
  const screen = await fsbSend({ action: 'readPage', params: {} });
  assert.equal(screen.success, true);
  assert.equal(screen.viewportOnly, true);
  assert.match(screen.note, /full: true/);
  assert.doesNotMatch(screen.text, /Book Z/);

  const whole = await fsbSend({ action: 'readPage', params: { full: true } });
  assert.equal(whole.success, true);
  assert.match(whole.text, /\[Book Z\]\(#z\)/);
  assert.equal(whole.viewportOnly, undefined);
  assert.equal(whole.note, undefined);
});

test('#204 skipped and empty elements leave no list numbers or emphasis marks', { skip: !chrome }, async () => {
  for (const full of [false, true]) {
    const { text } = await fsbSend({ action: 'readPage', params: { full } });
    assert.doesNotMatch(text, /^\s*(\d+\.|-|#+|>)\s*$/m, `no line holds only a list or heading mark:\n${text}`);
    assert.doesNotMatch(text, /^[*`]+$/m, `no line holds only emphasis marks:\n${text}`);
    assert.doesNotMatch(text, /\*{4,}/, 'empty star icons write no marks');
    assert.match(text, /\*\*3\*\* stars/, 'bold text keeps its marks, without a space inside');
    assert.match(text, /### \[Book A\]\(#a\)/);
  }
});

test('#209 a read says which frames it did not read', { skip: !chrome }, async () => {
  const plain = await fsbSend({ action: 'readPage', params: { full: true } });
  assert.equal(plain.framesSkipped, undefined, 'no frames, no notice');

  await evaluate(`(() => {
    const frame = document.createElement('iframe');
    frame.id = 'form-frame';
    frame.title = 'Embedded form';
    frame.srcdoc = '<input id="inside">';
    frame.style.cssText = 'width:300px;height:120px';
    document.body.insertBefore(frame, document.querySelector('.tall'));
    const pixel = document.createElement('iframe');
    pixel.style.cssText = 'width:1px;height:1px;border:0';
    document.body.appendChild(pixel);
    const hidden = document.createElement('iframe');
    hidden.style.display = 'none';
    document.body.appendChild(hidden);
  })()`);
  const read = await fsbSend({ action: 'readPage', params: { full: true } });
  assert.equal(read.framesSkipped?.count, 1, JSON.stringify(read.framesSkipped));
  assert.deepEqual(read.framesSkipped.frames, [{ src: '', title: 'Embedded form' }]);
  assert.match(read.note, /1 frame that FSB does not read/);

  const shot = await snapshot();
  assert.equal(shot.framesSkipped?.count, 1);
  assert.match(shot.note, /frame/);
  const dom = await fsbSend({ action: 'getDOM', options: {} });
  assert.equal(dom.framesSkipped?.count, 1);

  const missing = await fsbSend({ action: 'executeAction', tool: 'click', params: { selector: '#inside' } });
  assert.equal(missing.success, false);
  assert.match(missing.error, /not found/i);
  assert.match(missing.error, /inside a frame on this page/);
});

const readPage = (params = {}) => fsbSend({ action: 'readPage', params });
// What the extension's own agent calls (content/actions.js readPage).
const autopilotRead = (params = {}) => fsbSend({ action: 'executeAction', tool: 'readPage', params });

test('#223 a page laid out with nested tables is read row by row, with its links', { skip: !chrome }, async () => {
  await openPage(`${layout}?page=news`);
  const screen = await readPage();
  assert.deepEqual(screen.text.split('\n'), [
    '**[Reader News](news)**[new](newest) |[past](past) | [login](login)',
    '1. | [A story title that is longer than the forty characters a grid cell keeps](https://one.example/story) ([one.example](from?site=one.example) )',
    '120 points by[ada](user?id=ada)',
    '2. | [Second story](https://two.example/)',
  ]);
  assert.equal(screen.viewportOnly, true, 'the read still stops at the screen');
  assert.doesNotMatch(screen.note, /scope/, 'nothing was left out but what is off screen');
  const whole = await readPage({ full: true });
  assert.match(whole.text, /^3\. \| \[Story below the screen\]\(https:\/\/three\.example\/\)$/m);
  assert.equal(whole.note, undefined);
});

test('#223 a data table stays a grid; a table that lays things out does not', { skip: !chrome }, async () => {
  await openPage(`${layout}?page=tables`);
  const { text } = await readPage({ full: true });
  assert.deepEqual(text.split('\n'), [
    '| City | Opening hours for the public |',
    '| --- | --- |',
    '| Lisbon | Nine in the morning until half past s... |',
    'Weight | 2 kg',
    '**Free** delivery',
    'Left | Right',
    '## Card heading',
    'Card text',
    'Beside the card',
  ]);
});

test("#223 a data table's footer rows are read, last, wherever the markup has them", { skip: !chrome }, async () => {
  await openPage(`${layout}?page=tables`);
  const head = '<thead><tr><th>Item</th><th>Price</th></tr></thead>';
  const body = '<tbody><tr><td>Mug</td><td>12.00</td></tr></tbody><tbody><tr><td>Plate</td><td>9.00</td></tr></tbody>';
  const foot = '<tfoot><tr><th>Total</th><td>21.00</td></tr></tfoot>';
  for (const markup of [head + body + foot, foot + head + body]) {
    await evaluate(`document.body.innerHTML = ${JSON.stringify(`<table>${markup}</table>`)}`);
    assert.deepEqual((await readPage({ full: true })).text.split('\n'), [
      '| Item | Price |',
      '| --- | --- |',
      '| Mug | 12.00 |',
      '| Plate | 9.00 |',
      '| Total | 21.00 |',
    ]);
  }
});

test('#223 a read is the main area, and says what it left out', { skip: !chrome }, async () => {
  await openPage(`${layout}?page=shop`);
  const main = await readPage();
  assert.match(main.text, /^# Blue mug/);
  assert.match(main.text, /Matches the blue plate/, 'an aside inside the main area is part of it');
  assert.doesNotMatch(main.text, /Corner Shop|Sale rail|Skip to content|keeps hidden/);
  assert.equal(main.note,
    'Only the main content was read. Call read_page with scope: "all" to include navigation, header, footer and other content.');

  const all = await readPage({ scope: 'all' });
  for (const part of [/Skip to content/, /Corner Shop/, /Sale rail/, /# Blue mug/, /1 High Street/]) assert.match(all.text, part);
  assert.equal(all.note, undefined);
  const own = await autopilotRead({ scope: 'all' });
  assert.deepEqual([own.text, own.note], [all.text, undefined], 'the built-in agent reads the same');
  assert.ok((await autopilotRead()).text.startsWith(main.text.slice(0, 200)));
  assert.equal((await readPage({ selector: 'footer' })).text, 'Corner Shop, 1 High Street', 'a named part is read as it is');
});

test('the built-in agent\'s read leaves a cookie banner alone', { skip: !chrome }, async () => {
  await openPage(`${layout}?page=shop`);
  await evaluate(`delete window.__FSB_COOKIE_DISMISSED__;
    document.body.insertAdjacentHTML('beforeend', '<div id="onetrust-consent-sdk" style="position:fixed;bottom:0">We use cookies'
      + ' <button id="onetrust-accept-btn-handler" onclick="window.accepted = true">Accept</button></div>')`);
  assert.equal((await autopilotRead()).success, true);
  assert.equal(await evaluate('window.accepted === true'), false, 'it presses nothing');
  await readPage();
  assert.equal(await evaluate('window.accepted === true'), true, 'the MCP read takes the banner away, as before');
});

// Found live: the figure asked for stood in a box beside the article, and an
// answer such as "Your message was sent" stands outside most main areas. An
// MCP client hears of new text with the action's answer; the agent has its read.
test('the built-in agent also reads what holds little outside the main content', { skip: !chrome }, async () => {
  await openPage(`${layout}?page=shop`);
  const words = (count) => 'Every message gets a number. '.repeat(count);
  const rail = Array.from({ length: 12 }, (_, i) => `<li><a href="/${i}">Kettle ${i}</a> now cheaper</li>`).join('');
  await setBody(`<a href="#main">Skip to content</a><header>Corner Shop <nav><a href="/mugs">Mugs</a> and plates</nav></header>
    <main id="main"><h1>Contact us</h1><p>${words(10)}</p></main>
    <aside><header>Your order</header><p>Two mugs, $48 <a href="/order">Change</a></p></aside><aside><ul>${rail}</ul></aside>
    <div class="toasts"><div role="status">Your message was sent. Your number is HB-2291.</div></div>
    <div class="legal">${words(40)}</div><footer>Call 555 0100</footer>`);
  const own = await autopilotRead({ full: true });
  assert.match(own.text, /^# Contact us\n/);
  assert.match(own.text, /Your order\nTwo mugs, \$48 ?\[Change\]\(\/order\)\nYour message was sent\. Your number is HB-2291\.$/);
  assert.doesNotMatch(own.text, /Skip to content|Corner Shop|Mugs|Kettle|555 0100/, 'not the page\'s frame, a list of links or a link by itself');
  assert.equal(own.note, 'Only the main content was read. Call read_page with scope: "all" to include navigation, header, sidebar, footer and other content.');
  assert.equal(own.charCount, own.text.length);
  assert.doesNotMatch((await readPage({ full: true })).text, /Your order|HB-2291/, 'an MCP client\'s read is the main content');

  // Without a main area: the facts beside an article.
  await setBody(`<h1>Port Alder</h1><aside><table><tr><th>Population</th><td>48,213</td></tr></table></aside><p>${words(10)}</p>`);
  assert.match((await autopilotRead()).text, /^# Port Alder\n(\|.*\n)*\| Population \| 48,213 \|\n/m);
  assert.doesNotMatch((await readPage()).text, /48,213/);

  // Many small parts are not little, and do not make up for a main area with nothing in it.
  await setBody(`<main><p>${words(10)}</p></main>${['One', 'Two', 'Three'].map((name) => `<div>Part ${name}. ${words(32)}</div>`).join('')}`);
  const parts = await autopilotRead({ full: true });
  assert.deepEqual(['One', 'Two', 'Three'].map((name) => parts.text.includes(`Part ${name}.`)), [true, true, false]);
  assert.match(parts.note, /to include other content\.$/);
  await setBody(`<header>Corner Shop</header><main>Loading</main><div>${words(10)}</div>`);
  assert.equal((await autopilotRead()).note, 'The main content holds little text, so navigation and other parts were read too.');
});

test('#223 an open dialog is read wherever it sits', { skip: !chrome }, async () => {
  for (const page of ['shop', 'blog']) {
    await openPage(`${layout}?page=${page}`);
    await evaluate(`(() => {
      const dialog = '<div role="dialog" aria-label="Confirm"><p>Remove this item?</p></div>';
      document.querySelector('body > header').insertAdjacentHTML('beforeend', dialog + dialog.replace('this', 'the hidden').replace('role', 'hidden role'));
      document.body.insertAdjacentHTML('beforeend', '<div><dialog open style="position:static">Undo the change?</dialog></div>');
    })()`);
    const { text } = await readPage({ full: true });
    assert.match(text, /Remove this item\?/, page);
    assert.match(text, /Undo the change\?/, page);
    assert.doesNotMatch(text, /hidden item|Sale rail|Archive rail/, page);
  }
});

test('#223 an open dialog on screen is read from a container that is off screen', { skip: !chrome }, async () => {
  // A portal at the end of a long page: the container has scrolled out of
  // view or lies below the screen, and the dialog in it covers the screen.
  const panel = '<div style="position:fixed;inset:0"><h2>Remove item?</h2><p>This cannot be undone.</p></div>';
  const portals = {
    'the dialog itself is fixed': `<div role="dialog" style="position:fixed;inset:0"><h2>Remove item?</h2><p>This cannot be undone.</p></div>`,
    'a fixed panel in a dialog without a height': `<div role="dialog" style="position:relative">Below the screen${panel}</div>`,
    'and one level further down': `<div role="dialog" style="position:relative"><div>${panel}</div></div>`,
  };
  for (const page of ['shop', 'blog']) {
    for (const [what, dialog] of Object.entries(portals)) {
      await openPage(`${layout}?page=${page}`);
      await evaluate(`(() => {
        document.querySelector('main, article').insertAdjacentHTML('beforeend', '<div style="height:3000px"></div><p>End of the page</p>');
        document.body.insertAdjacentHTML('beforeend', '<div id="portal"><p>Portal text</p>'
          + '<p style="position:fixed;top:0">Toast</p>' + ${JSON.stringify(dialog)} + '</div>');
      })()`);
      assert.ok(await evaluate(`document.getElementById('portal').getBoundingClientRect().top > innerHeight`), 'the container is off screen');
      const main = await readPage();
      const all = await readPage({ scope: 'all' });
      for (const [scope, { text }] of Object.entries({ main, all })) {
        assert.match(text, /^## Remove item\?\nThis cannot be undone\.$/m, `${page}, ${scope}: ${what}`);
        assert.doesNotMatch(text, /Portal text|Below the screen|End of the page|Toast/, `${page}, ${scope}: only the dialog comes with it`);
      }
      assert.equal((await autopilotRead()).text, main.text, 'the built-in agent reads the same');
    }
  }
});

test('#223 an open dialog in a web component is read, however deep its shadow root', { skip: !chrome }, async () => {
  const dialog = (text) => `<div role="dialog" style="position:fixed;inset:0"><h2>${text}</h2><p>From the component.</p></div>`;
  for (const [page, long] of [['shop', false], ['shop', true], ['blog', true]]) {
    await openPage(`${layout}?page=${page}`);
    await evaluate(`(() => {
      if (${long}) document.querySelector('main, article').insertAdjacentHTML('beforeend', '<div style="height:3000px"></div>');
      const host = (parent, html) => {
        const el = document.createElement('x-host');
        parent.append(el);
        el.attachShadow({ mode: 'open' }).innerHTML = '<p>Component text</p>' + html;
        return el.shadowRoot;
      };
      const outer = host(document.body, '');
      host(outer, ${JSON.stringify(dialog('Session expired'))});
      host(document.body, '<div role="dialog" hidden><p>Not open yet</p></div>');
      // An open dialog inside a dialog is part of it, and read once.
      host(outer.querySelector('x-host').shadowRoot.querySelector('[role=dialog]'), '<div role="dialog"><p>Sign in again</p></div>');
    })()`);
    const where = `${page}, ${long ? 'long' : 'short'}`;
    const main = (await readPage()).text;
    assert.match(main, /^## Session expired\nFrom the component\.\n/m, where);
    assert.equal(main.match(/Sign in again/g)?.length, 1, where);
    assert.doesNotMatch(main, /Component text\n## Session|Not open yet/, where);
    const all = (await readPage({ scope: 'all' })).text;
    assert.match(all, /^## Session expired$/m, `${where}, all`);
    assert.equal(all.match(/Sign in again/g)?.length, 1, `${where}, all`);
    assert.doesNotMatch(all, /Not open yet/, `${where}, all`);
  }
});

test('#223 what is off screen in and around a dialog is not read, nor named as left out', { skip: !chrome }, async () => {
  await openPage(`${layout}?page=shop`);
  await evaluate(`(() => {
    document.querySelectorAll('body > :not(main)').forEach((el) => el.remove());
    document.querySelector('main').insertAdjacentHTML('beforeend', '<div style="height:3000px"></div>');
    document.body.insertAdjacentHTML('beforeend', '<div>Portal text<p>More of it</p>'
      + '<div role="dialog" style="position:fixed;top:0;height:200px;overflow:auto"><p>Pick a size</p>'
      + '<div style="height:4000px"></div><p>Last size</p></div></div>');
  })()`);
  const { text, note } = await readPage();
  assert.match(text, /Pick a size/);
  assert.doesNotMatch(text, /Last size|Portal text|More of it/);
  assert.equal(note, 'Only the part of the page on screen was read. Call read_page with full: true to read the whole page.');
});

test('#223 a page without a main area is read without its navigation, header, footer and sidebar', { skip: !chrome }, async () => {
  await openPage(`${layout}?page=blog`);
  const { text, note } = await readPage({ full: true });
  assert.match(text, /^# Night trains are back/, 'an article keeps its own header');
  assert.match(text, /Filed from Vienna$/, 'and its own footer');
  assert.doesNotMatch(text, /Field Notes|Archive rail|Most read/);
  assert.equal(note, 'Only the main content was read. Call read_page with scope: "all" to include header, navigation, sidebar and footer.');
});

test('#223 a nearly empty main area is not taken for the page', { skip: !chrome }, async () => {
  await openPage(`${layout}?page=thin`);
  const { text, note, stabilityWaited } = await readPage();
  assert.match(text, /Thank you/);
  assert.match(text, /Order 1138/);
  assert.equal(note, 'The main content holds little text, so navigation and other parts were read too.');
  assert.equal(stabilityWaited, true, 'the page as a whole holds little text, so it may still be loading');
});

test('#223 a short main area on a page with plenty of text is not waited for', { skip: !chrome }, async () => {
  await openPage(`${layout}?page=signin`);
  const { text, note, stabilityWaited } = await readPage();
  assert.ok(text.length >= 200, `${text.length} characters`);
  assert.match(text, /Opening hours and branches/);
  assert.match(text, /^# Sign in$/m);
  assert.equal(note, 'The main content holds little text, so navigation and other parts were read too.');
  assert.equal(stabilityWaited, false, 'the page has loaded: a wait would only delay the answer');
});

test('#223 a main area that fills in during the wait is returned on its own', { skip: !chrome }, async () => {
  await openPage(`${layout}?page=thin`);
  await evaluate(`void setTimeout(() => {
    document.querySelector('main').innerHTML = '<h1>Order 1138</h1><p>' + 'Two mugs and a plate. '.repeat(12) + '</p>';
  }, 100)`);
  const { text, note, stabilityWaited } = await readPage();
  assert.equal(stabilityWaited, true);
  assert.match(text, /^# Order 1138\nTwo mugs and a plate\./);
  assert.doesNotMatch(text, /Your orders|leaves the warehouse/);
  assert.equal(note, 'Only the main content was read. Call read_page with scope: "all" to include navigation and other content.');
});

test('#223 a main area shown through a web component\'s slot is found', { skip: !chrome }, async () => {
  await openPage(`${layout}?page=slotted`);
  const { text, note } = await readPage();
  assert.match(text, /^# Slotted heading/);
  assert.doesNotMatch(text, /Home rail|Frame banner/);
  assert.match(note, /include navigation and other content\.$/);
});

test('#223 code and table rows count towards the 50,000 character cap', { skip: !chrome }, async () => {
  await openPage(`${layout}?page=long`);
  const { text } = await readPage({ full: true });
  assert.ok(text.length > 49000 && text.length < 50100, `${text.length} characters`);
  assert.match(text, /\[\.\.\.text truncated at 50K chars\]$/);
});

// --- The page outline (#223): get_page_snapshot with format "outline" --------

const outlinePage = new URL('./fixtures/outline.html', import.meta.url).href;
const outline = (options = {}) => fsbSend({ action: 'getOutline', options });
// The outline's lines with every ref written as [e]: a test states what is
// listed, not how the refs happened to be numbered.
const plainLines = text => text.split('\n').map(line => line.replace(/\[e\d+\]/g, '[e]'));
const listedLines = text => plainLines(text).filter(line => line.startsWith('- '));
const outlineRef = (text, start) => {
  const line = text.split('\n').find(candidate => candidate.replace(/^[-+~] /, '').startsWith(start + ' ['));
  return line ? line.slice(line.indexOf(start) + start.length).match(/\[(e\d+)\]/)[1] : undefined;
};

test('#223 the outline lists what can be acted on, one line each, under its headings', { skip: !chrome }, async () => {
  await openPage(outlinePage);
  const result = await outline();
  assert.equal(result.success, true, JSON.stringify(result));
  const lines = plainLines(result.outline);
  assert.equal(lines[0], '# Outline shop');
  assert.match(lines[1], /^> URL: file:.*outline\.html \| Scroll: top, more below$/);
  assert.deepEqual(lines.slice(2), [
    '> Not listed: navigation (3), header links (2), footer (2), sidebar (1). scope: "all" lists them; find searches them.',
    '- searchbox "Search the shop" [e]',
    '- button "Cart (2)" [e]',
    '## Checkout',
    '### Shipping',
    '- textbox "Full name" [e] required',
    '- combobox "Country" [e] = "Portugal"',
    '- textbox "Delivery day" [e] type=date',
    '- label "Gift wrap" [e] checked',
    '###### Speed',
    '- radio "Standard" [e] checked',
    '- radio "Express" [e]',
    '- textbox "Card PIN" [e] = "[hidden]" type=password',
    '- textbox "coupon" [e]',
    '- button "Apply" [e] disabled',
    '- button "Place order" [e]',
    '### Your basket',
    '- link "Blue mug" [e]',
    '- clickable "Remove all" [e]',
    '- link "Help" [e]',
    '- link [e] -> /terms',
    '- button "Delivery notes" [e] collapsed',
    '### Far below',
    '- button "Back to top" [e]',
  ]);
  assert.equal(result.mode, 'outline');
  assert.equal(result.elementCount, 18);
  assert.equal(result.totalElements, 18);
  assert.equal(result.truncated, false);
  // No two lines share a ref.
  const refs = result.outline.match(/\[e\d+\]/g);
  assert.equal(new Set(refs).size, refs.length);
});

test('#223 an outline ref passed as the selector acts on its element', { skip: !chrome }, async () => {
  await openPage(outlinePage);
  const first = (await outline()).outline;
  const typed = await fsbSend({ action: 'executeAction', tool: 'type', params: { selector: outlineRef(first, 'textbox "Full name"'), text: 'Ada' } });
  assert.equal(typed.success, true, JSON.stringify(typed));
  assert.equal(await evaluate(`document.querySelector('#name').value`), 'Ada');
  const clicked = await fsbSend({ action: 'executeAction', tool: 'click', params: { selector: outlineRef(first, 'clickable "Remove all"') } });
  assert.equal(clicked.success, true, JSON.stringify(clicked));
  assert.equal(await evaluate('window.bareClicks'), 1);
  // The label that stands for the checkbox the page keeps out of sight.
  const toggled = await fsbSend({ action: 'executeAction', tool: 'click', params: { selector: outlineRef(first, 'label "Gift wrap"') } });
  assert.equal(toggled.success, true, JSON.stringify(toggled));
  assert.equal(await evaluate(`document.querySelector('#gift').checked`), false);
  const after = plainLines((await outline()).outline);
  assert.ok(after.includes('- textbox "Full name" [e] = "Ada" required'), after.join('\n'));
  assert.ok(after.includes('- label "Gift wrap" [e]'), after.join('\n'));
});

test('#223 a ref stays with its element from one outline to the next', { skip: !chrome }, async () => {
  await openPage(outlinePage);
  const first = (await outline()).outline;
  const placeRef = outlineRef(first, 'button "Place order"');
  const nameRef = outlineRef(first, 'textbox "Full name"');
  assert.ok(placeRef && nameRef, first);
  // A new element ahead of them in the document takes a new ref, not theirs.
  await evaluate(`(() => {
    const button = document.createElement('button');
    button.textContent = 'Use my saved address';
    document.querySelector('#ship').prepend(button);
  })()`);
  const second = (await outline()).outline;
  assert.equal(outlineRef(second, 'button "Place order"'), placeRef);
  assert.equal(outlineRef(second, 'textbox "Full name"'), nameRef);
  const added = outlineRef(second, 'button "Use my saved address"');
  assert.ok(added && !first.includes(`[${added}]`), second);
  // An element that left the page takes its ref with it: the ref fails, it
  // does not come to name whatever stands there now.
  await evaluate(`document.querySelector('#ship > button').remove()`);
  const stale = await fsbSend({ action: 'executeAction', tool: 'click', params: { selector: added } });
  assert.equal(stale.success, false);
  assert.equal(stale.refStale, true, JSON.stringify(stale));
});

test('#223 scope "all" lists the navigation, header links, sidebar and footer too', { skip: !chrome }, async () => {
  await openPage(outlinePage);
  const result = await outline({ scope: 'all' });
  const lines = listedLines(result.outline);
  for (const line of ['- link "Corner Shop" [e]', '- link "Account" [e]', '- link "Sale" [e]', '- link "From the blog" [e]', '- link "Contact us" [e]']) {
    assert.ok(lines.includes(line), `${line}\n${result.outline}`);
  }
  assert.equal(lines.length, 26);
  assert.doesNotMatch(result.outline, /Not listed/);
});

test('#223 with a modal dialog open the outline is the dialog', { skip: !chrome }, async () => {
  await openPage(outlinePage);
  await evaluate(`document.querySelector('#confirm').showModal()`);
  const result = await outline();
  const lines = plainLines(result.outline).slice(2);
  assert.match(lines[0], /^> A dialog is open \("Remove the mug\?"\): only its elements are listed, not the 26 behind it\. scope: "all" lists the whole page\.$/);
  assert.deepEqual(lines.slice(1), ['- button "Remove" [e]', '- button "Keep" [e]']);
  const all = listedLines((await outline({ scope: 'all' })).outline);
  assert.equal(all.length, 28);
  // A dialog that is not modal is part of the page.
  await evaluate(`(() => { const d = document.querySelector('#confirm'); d.close(); d.show(); })()`);
  const beside = listedLines((await outline()).outline);
  assert.ok(beside.includes('- button "Remove" [e]') && beside.includes('- button "Place order" [e]'), beside.join('\n'));
});

test('#223 a page with more elements than the limit keeps those on screen and the form controls first', { skip: !chrome }, async () => {
  await openPage(outlinePage);
  await evaluate(`(() => {
    const far = document.createElement('div');
    for (let i = 1; i <= 150; i++) {
      const link = document.createElement('a');
      link.href = '/far/' + i;
      link.textContent = 'Far link ' + i;
      const button = document.createElement('button');
      button.textContent = 'Far button ' + i;
      far.append(link, ' ', button, ' ');
    }
    document.querySelector('main').append(far);
  })()`);
  const result = await outline();
  const lines = listedLines(result.outline);
  assert.equal(lines.length, 80);
  assert.equal(result.elementCount, 80);
  assert.equal(result.totalElements, 318);
  assert.equal(result.truncated, true);
  assert.match(result.outline, /^> 80 of 318 elements are listed, those on screen and the form controls first\. For the rest: max_items \(200 at most\), find, within, or scroll\.$/m);
  assert.ok(lines.includes('- searchbox "Search the shop" [e]') && lines.includes('- link "Blue mug" [e]'), 'what is on screen is kept');
  assert.equal(lines.filter(line => line.startsWith('- link "Far link')).length, 0, 'buttons off screen come before links off screen');
  assert.ok(lines.filter(line => line.startsWith('- button "Far button')).length > 50);
  // What is kept is listed in the page's order.
  assert.ok(lines.indexOf('- button "Far button 1" [e]') < lines.indexOf('- button "Far button 2" [e]'));
  assert.equal(listedLines((await outline({ maxItems: 10 })).outline).length, 10);
  assert.equal(listedLines((await outline({ maxItems: 999 })).outline).length, 200);
});

test('#223 find lists the elements that match, wherever they are on the page', { skip: !chrome }, async () => {
  await openPage(outlinePage);
  const privacy = await outline({ find: 'privacy' });
  assert.deepEqual(plainLines(privacy.outline).slice(2), ['> 1 match "privacy".', '- link "Privacy" [e] (footer)']);
  assert.equal(privacy.mode, 'find');
  assert.deepEqual(plainLines((await outline({ find: 'ACCOUNT' })).outline).slice(2), ['> 1 match "ACCOUNT".', '- link "Account" [e] (header)']);
  // Every word has to be there; role, name, value and address all count.
  assert.deepEqual(listedLines((await outline({ find: 'button place' })).outline), ['- button "Place order" [e]']);
  assert.deepEqual(listedLines((await outline({ find: 'portugal' })).outline), ['- combobox "Country" [e] = "Portugal"']);
  assert.deepEqual(listedLines((await outline({ find: '/terms' })).outline), ['- link [e] -> /terms']);
  assert.deepEqual(listedLines((await outline({ find: 'radio' })).outline), ['- radio "Standard" [e] checked', '- radio "Express" [e]']);
  // A number is looked for in what the element says, not in the refs.
  assert.deepEqual(listedLines((await outline({ find: '2' })).outline), ['- button "Cart (2)" [e] (header)']);
  assert.equal((await outline({ find: 'e1' })).elementCount, 0);
  const none = await outline({ find: 'zebra crossing' });
  assert.equal(none.elementCount, 0);
  assert.match(none.outline, /^> Nothing on the page matches "zebra crossing"\./m);
  // A match is found past the limit of a plain outline.
  await evaluate(`(() => {
    for (let i = 1; i <= 120; i++) {
      const button = document.createElement('button');
      button.textContent = 'Filler ' + i;
      document.querySelector('main').append(button);
    }
    const last = document.createElement('a');
    last.href = '/receipt';
    last.textContent = 'Print the receipt';
    document.querySelector('main').append(last);
  })()`);
  assert.doesNotMatch((await outline()).outline, /Print the receipt/);
  assert.deepEqual(listedLines((await outline({ find: 'receipt' })).outline), ['- link "Print the receipt" [e]']);
  const many = await outline({ find: 'filler', maxItems: 5 });
  assert.equal(many.totalElements, 120);
  assert.match(many.outline, /^> 120 match "filler"; the first 5 are listed\.$/m);
});

test('#223 within lists what is inside one element', { skip: !chrome }, async () => {
  await openPage(outlinePage);
  const form = await outline({ within: '#ship' });
  assert.equal(form.mode, 'within');
  assert.deepEqual(plainLines(form.outline).slice(2), [
    '- textbox "Full name" [e] required',
    '- combobox "Country" [e] = "Portugal"',
    '- textbox "Delivery day" [e] type=date',
    '- label "Gift wrap" [e] checked',
    '###### Speed',
    '- radio "Standard" [e] checked',
    '- radio "Express" [e]',
    '- textbox "Card PIN" [e] = "[hidden]" type=password',
    '- textbox "coupon" [e]',
    '- button "Apply" [e] disabled',
    '- button "Place order" [e]',
  ]);
  // A part the plain outline leaves out can be asked for by itself.
  assert.deepEqual(listedLines((await outline({ within: 'footer' })).outline), ['- link "Privacy" [e]', '- link "Contact us" [e]']);
  assert.deepEqual(listedLines((await outline({ within: '#ship', find: 'textbox' })).outline), [
    '- textbox "Full name" [e] required',
    '- textbox "Delivery day" [e] type=date',
    '- textbox "Card PIN" [e] = "[hidden]" type=password',
    '- textbox "coupon" [e]',
  ]);
  assert.match((await outline({ within: '#ship', find: 'privacy' })).outline, /^> Nothing inside that element matches "privacy"\./m);
  const missing = await outline({ within: '#nowhere' });
  assert.equal(missing.success, false);
  assert.match(missing.error, /Nothing on the page matches within: "#nowhere"/);
  assert.equal((await outline({ within: 'e9999' })).success, false);
});

test('#223 diff lists what changed since the last outline', { skip: !chrome }, async () => {
  await openPage(outlinePage);
  const first = await outline({ diff: true });
  assert.match(first.outline, /^> No earlier outline of this page to compare with; this is the page as it is\.$/m);
  assert.equal(listedLines(first.outline).length, 18);
  const same = await outline({ diff: true });
  assert.deepEqual(plainLines(same.outline).slice(2), ['> No element changed since the last outline.']);
  assert.equal(same.mode, 'diff');

  const nameRef = outlineRef(first.outline, 'textbox "Full name"');
  const applyRef = outlineRef(first.outline, 'button "Apply"');
  await evaluate(`(() => {
    document.querySelector('#name').value = 'Ada';
    document.querySelector('#apply').disabled = false;
    document.querySelector('#bare').remove();
    const done = document.createElement('button');
    done.textContent = 'Undo';
    document.querySelector('main').append(done);
    // Outside what a plain outline lists: a change anywhere on the page counts.
    document.querySelector('footer a').textContent = 'Privacy and cookies';
  })()`);
  const changed = await outline({ diff: true });
  const lines = plainLines(changed.outline).slice(2);
  assert.equal(lines[0], '> Since the last outline: 1 added (+), 3 changed (~), 1 gone (-).');
  assert.deepEqual(lines.slice(1).sort(), [
    '+ button "Undo" [e]',
    '- clickable "Remove all" [e]',
    '~ button "Apply" [e]',
    '~ link "Privacy and cookies" [e]',
    '~ textbox "Full name" [e] = "Ada" required',
  ].sort());
  assert.ok(changed.outline.includes(`~ textbox "Full name" [${nameRef}]`) && changed.outline.includes(`~ button "Apply" [${applyRef}]`),
    'a changed element keeps its ref');
  // Each outline is the next one's baseline, whatever it was asked for.
  assert.deepEqual(plainLines((await outline({ diff: true })).outline).slice(2), ['> No element changed since the last outline.']);
  await evaluate(`document.querySelector('#name').value = 'Grace'`);
  await outline({ find: 'coupon' });
  assert.deepEqual(plainLines((await outline({ diff: true })).outline).slice(2), ['> No element changed since the last outline.']);
  // Asking for links does not make every link look changed.
  await outline({ links: true });
  assert.deepEqual(plainLines((await outline({ diff: true })).outline).slice(2), ['> No element changed since the last outline.']);
  // A markdown snapshot starts the refs over, and the comparison with them.
  await snapshot();
  assert.match((await outline({ diff: true })).outline, /No earlier outline of this page/);
});

test('#223 diff keeps to the element or the words it was asked about', { skip: !chrome }, async () => {
  const change = `(() => {
    const button = (text) => Object.assign(document.createElement('button'), { type: 'button', textContent: text });
    // Inside the form: one added, one changed, one gone.
    document.querySelector('#ship').append(button('Save address'));
    document.querySelector('#name').value = 'Ada';
    document.querySelector('#apply').remove();
    // Outside it: the same.
    document.querySelector('main').append(button('Save basket'));
    document.querySelector('footer a').textContent = 'Privacy and cookies';
    document.querySelector('#bare').remove();
  })()`;
  const diffOf = async (options) => {
    await openPage(outlinePage);
    await outline();
    await evaluate(change);
    const result = await outline({ diff: true, ...options });
    assert.equal(result.mode, 'diff');
    return { result, lines: plainLines(result.outline).slice(2) };
  };

  const inForm = await diffOf({ within: '#ship' });
  assert.deepEqual(inForm.lines, [
    '> Since the last outline, inside that element: 1 added (+), 1 changed (~), 1 gone (-).',
    '> 3 other changes on the page are not listed; the next diff starts after them.',
    '~ textbox "Full name" [e] = "Ada" required',
    '+ button "Save address" [e]',
    '- button "Apply" [e] disabled',
  ]);
  assert.equal(inForm.result.elementCount, 3);
  assert.equal(inForm.result.totalElements, 3);
  // As it says, the next diff starts from here.
  assert.deepEqual(plainLines((await outline({ diff: true })).outline).slice(2), ['> No element changed since the last outline.']);

  assert.deepEqual((await diffOf({ find: 'save' })).lines, [
    '> Since the last outline, matching "save": 2 added (+), 0 changed (~), 0 gone (-).',
    '> 4 other changes on the page are not listed; the next diff starts after them.',
    '+ button "Save address" [e]',
    '+ button "Save basket" [e]',
  ]);
  // What is gone is matched by what it was, and a link by where it goes.
  assert.deepEqual((await diffOf({ find: 'Remove ALL' })).lines.slice(2), ['- clickable "Remove all" [e]']);
  assert.deepEqual((await diffOf({ find: 'link /privacy' })).lines.slice(2), ['~ link "Privacy and cookies" [e]']);

  assert.deepEqual((await diffOf({ within: '#ship', find: 'save' })).lines, [
    '> Since the last outline, matching "save" inside that element: 1 added (+), 0 changed (~), 0 gone (-).',
    '> 5 other changes on the page are not listed; the next diff starts after them.',
    '+ button "Save address" [e]',
  ]);
  assert.deepEqual((await diffOf({ within: 'nav', find: 'zebra' })).lines, [
    '> No element matching "zebra" inside that element changed since the last outline.',
    '> 6 other changes on the page are not listed; the next diff starts after them.',
  ]);
  const missing = await outline({ diff: true, within: '#nowhere' });
  assert.equal(missing.success, false);
});

test('#223 a diff of one part follows what a change took away or renamed', { skip: !chrome }, async () => {
  await openPage(outlinePage);
  await outline();
  assert.deepEqual(plainLines((await outline({ diff: true, within: '#ship' })).outline).slice(2),
    ['> No element inside that element changed since the last outline.'], 'nothing changed anywhere, so nothing is left out');
  assert.deepEqual(plainLines((await outline({ diff: true, find: 'mug' })).outline).slice(2),
    ['> No element matching "mug" changed since the last outline.']);

  // A button that says something else once it was pressed: found by the name
  // it had, and by the one it has.
  const place = `document.querySelector('#ship [type=submit]')`;
  await evaluate(`${place}.value = 'Order placed'`);
  const was = plainLines((await outline({ diff: true, find: 'place order' })).outline).slice(2);
  assert.deepEqual(was, [
    '> Since the last outline, matching "place order": 0 added (+), 1 changed (~), 0 gone (-).',
    '~ button "Order placed" [e]',
  ]);
  await evaluate(`${place}.value = 'Thank you'`);
  assert.deepEqual(plainLines((await outline({ diff: true, find: 'thank' })).outline).slice(2)[1], '~ button "Thank you" [e]');

  // A whole block that left with its elements: each was inside what held the
  // block, by a selector or by a ref.
  await evaluate(`(() => {
    const block = document.createElement('div');
    block.id = 'offers';
    block.innerHTML = '<div><div><button type="button">Take it</button></div></div><a href="/no">No thanks</a>';
    document.querySelector('main').append(block);
    document.querySelector('footer').append(Object.assign(document.createElement('button'), { id: 'later', textContent: 'Later' }));
  })()`);
  await outline();
  await evaluate(`document.querySelector('#offers').remove(); document.querySelector('#later').remove()`);
  assert.deepEqual(plainLines((await outline({ diff: true, within: 'main' })).outline).slice(2), [
    '> Since the last outline, inside that element: 0 added (+), 0 changed (~), 2 gone (-).',
    '> 1 other change on the page is not listed; the next diff starts after it.',
    '- button "Take it" [e]',
    '- link "No thanks" [e]',
  ]);
});

test('#223 a diff of one part names the frames in it and the text that is new there', { skip: !chrome }, async () => {
  await openPage(outlinePage);
  await addFrames([['#card', 'before', { title: 'Card details' }], ['footer', 'append', { title: 'Newsletter' }]]);
  await outline({ frames: true, texts: true });
  const say = (where, text) => `document.querySelector('${where}').append(Object.assign(document.createElement('p'), { textContent: '${text}' }))`;
  await evaluate(`${say('main', 'Saved to your basket')}; ${say('footer', 'Newsletter sent')}`);
  const inMain = await outline({ frames: true, texts: true, diff: true, within: 'main' });
  assert.deepEqual(inMain.frames, [{ index: 0, name: 'Card details', placed: false }]);
  assert.deepEqual(plainLines(inMain.outline).slice(2), [
    '> Since the last outline, inside that element: 0 added (+), 0 changed (~), 0 gone (-), 1 new line of text.',
    '> 1 other change on the page is not listed; the next diff starts after it.',
    '+ text "Saved to your basket"',
  ]);
  // find matches elements, never the page's text.
  await evaluate(say('main', 'Another basket line'));
  assert.deepEqual(plainLines((await outline({ texts: true, diff: true, find: 'basket' })).outline).slice(2), [
    '> No element matching "basket" changed since the last outline.',
    '> 1 other change on the page is not listed; the next diff starts after it.',
  ]);
});

test('#223 links: true adds where each link goes', { skip: !chrome }, async () => {
  await openPage(outlinePage);
  const lines = listedLines((await outline({ links: true })).outline);
  assert.ok(lines.includes('- link "Blue mug" [e] -> #mug'), lines.join('\n'));
  assert.ok(lines.includes('- link "Help" [e] -> /help'), lines.join('\n'));
  assert.ok(lines.includes('- link [e] -> /terms'), 'a link without a name says where it goes once');
});

// --- The outline as the built-in agent takes it (ai/loop-tools.js dispatch) --

const setBody = html => evaluate(`document.body.innerHTML = ${JSON.stringify(html)}`);
const agentOutline = (options = {}) => outline({ details: true, fill: true, texts: true, ...options });
// Everything under the title and the URL.
const linesBelow = async options => plainLines((await agentOutline(options)).outline).slice(2);

test('details: controls that read alike come under the text beside them', { skip: !chrome }, async () => {
  await openPage(outlinePage);
  const row = (number, name, total, more = '') => `<tr><td><input type="checkbox" aria-label="Select row"></td><td>${number}</td><td>${name}</td><td>${total}</td><td><button>Edit</button> <button${more}>Delete</button></td></tr>`;
  await setBody(`<h1>Invoices</h1><table><thead><tr><th></th><th>Number</th><th>Customer</th><th>Total</th><th>Actions</th></tr></thead><tbody>
    ${row('INV-1', 'Dana Whitfield', '$120.00')}${row('INV-2', 'Lee Park', '$75.50', ' disabled')}</tbody></table>`);
  assert.deepEqual(await linesBelow(), [
    '## Invoices',
    '- text "INV-1 Dana Whitfield $120.00"',
    '- checkbox "Select row" [e] unchecked',
    '- button "Edit" [e]',
    '- button "Delete" [e]',
    '- text "INV-2 Lee Park $75.50"',
    '- checkbox "Select row" [e] unchecked',
    '- button "Edit" [e]',
    '- button "Delete" [e] disabled',
  ]);
  assert.doesNotMatch((await outline()).outline, /- text|unchecked/, 'an MCP client asks for it');

  await setBody(`<h2>Mugs</h2><div><div><div>Blue Mug</div><div>$12.00</div><div><button>Add to cart</button></div></div>
      <div><div>Red Mug</div><div hidden>Sold out</div><div aria-hidden="true">12 dollars</div><div><button>Add to cart</button></div></div></div>
    <h2>Questions</h2><div><p>Do you smoke?</p><label><input type="radio" name="a"> Yes</label> <label><input type="radio" name="a"> No</label></div>
      <div><p>Do you drive?</p><label><input type="radio" name="b" checked> Yes</label> <label><input type="radio" name="b"> No</label></div>
    <h2>Account</h2><dl><dt>Name</dt><dd>Lee Park <button>Change</button></dd><dt>Email</dt><dd>lee@example.com <button>Change</button></dd></dl>
    <h2>Alerts</h2><section style="display:grid;grid-template-columns:200px 60px"><div>Order updates</div><div><button role="switch" aria-checked="true"></button></div><div>Offers</div><div><button role="switch" aria-checked="false"></button></div></section>
    <h2>In a line</h2><p>Tea <button>Buy</button> Coffee <button>Buy</button></p>
    <h2>Alone</h2><div><span>Dark mode</span> <span><input type="checkbox"></span></div>`);
  assert.deepEqual(await linesBelow(), [
    '### Mugs', '- text "Blue Mug $12.00"', '- button "Add to cart" [e]', '- text "Red Mug"', '- button "Add to cart" [e]',
    '### Questions', '- text "Do you smoke?"', '- radio "Yes" [e] unchecked', '- radio "No" [e] unchecked',
    '- text "Do you drive?"', '- radio "Yes" [e] checked', '- radio "No" [e] unchecked',
    '### Account', '- text "Name Lee Park"', '- button "Change" [e]', '- text "Email lee@example.com"', '- button "Change" [e]',
    '### Alerts', '- text "Order updates"', '- switch [e] checked', '- text "Offers"', '- switch [e] unchecked',
    '### In a line', '- text "Tea"', '- button "Buy" [e]', '- text "Coffee"', '- button "Buy" [e]',
    '### Alone', '- text "Dark mode"', '- checkbox [e] unchecked',
  ]);
});

test('details: a control that says enough itself gets no text', { skip: !chrome }, async () => {
  await openPage(outlinePage);
  // The product's link or heading above the button names it; two links of one
  // name to one place are one thing to click; a link without a name shows its
  // address; separators are no text, so the words before them are looked at.
  await setBody(`<div><a href="/a">Tall glass</a> $4 <button>Add</button></div><div><h3>Short glass</h3> $3 <button>Add</button></div>
    <p>A <a href="/str">str</a>, an <a href="/int">int</a> or a list of <a href="/str">str</a>.</p><p>Logo <a href="/home" style="display:inline-block;width:20px;height:20px"></a></p>
    <p>| <button>Next</button> |</p><p>&raquo; <button>Next</button></p>`);
  assert.deepEqual(await linesBelow(), [
    '- link "Tall glass" [e]', '- button "Add" [e]', '#### Short glass', '- button "Add" [e]',
    '- link "str" [e]', '- link "int" [e]', '- link "str" [e]', '- link [e] -> /home', '- text "Logo"', '- button "Next" [e]', '- button "Next" [e]',
  ]);
  // Links of one name to two places are two things to click.
  await setBody('<div>First story <a href="/1">Read more</a></div><div>Second story <a href="/2">Read more</a></div>');
  assert.deepEqual(await linesBelow(), ['- text "First story"', '- link "Read more" [e]', '- text "Second story"', '- link "Read more" [e]']);
  // One "Go" to a section: its text is the section's, not the button's.
  await setBody(['one', 'two'].map(name => `<div><p>${`Part ${name} of the page. `.repeat(30)}</p><div>Search in ${name} <button>Go</button></div></div>`).join(''));
  assert.deepEqual(await linesBelow(), ['- text "Search in one"', '- button "Go" [e]', '- text "Search in two"', '- button "Go" [e]']);
});

test('details: a dropdown names its options', { skip: !chrome }, async () => {
  await openPage(outlinePage);
  await setBody(`<label>Size <select><option>S</option><option selected>M</option><option>A size with a very long name indeed</option></select></label>
    <label>Year <select disabled>${Array.from({ length: 10 }, (_, i) => `<option>${2020 + i}</option>`).join('')}</select></label>
    <label>Max price: <input type="range" id="max" value="5"> <output for="max">5</output></label><label>Total <output>12</output></label>
    <label>Sort by <select id="sort"><option>Newest</option></select></label>`);
  await evaluate(`document.querySelector('#sort').value = 'no such option'`);
  assert.deepEqual(await linesBelow(), [
    '- combobox "Size" [e] = "M" options: S | M | A size with a very long nam...',
    '- combobox "Year" [e] = "2020" disabled options: 2020 | 2021 | 2022 | 2023 | 2024 | 2025 | 2026 | 2027 | 2 more',
    '- slider "Max price: 5" [e] = "5" type=range',
    '- combobox "Sort by" [e] nothing selected options: Newest'
  ], 'and the label of a number the page works out is nothing to act on');
});

// Found live: the list says "unchecked" of a switch the page draws itself, so
// the model called check_box on it, which took native boxes alone.
test('check_box takes every box and switch the list gives a state', { skip: !chrome }, async () => {
  await openPage(outlinePage);
  await evaluate(`(() => {
    document.body.innerHTML = '<main><h1>Settings</h1>'
      + '<button role="switch" aria-checked="false">Compact view</button>'
      + '<div role="checkbox" aria-checked="true" tabindex="0" id="news">Newsletter</div>'
      + '<p><input type="checkbox" id="gift" style="display:none"><label for="gift">Gift wrap</label></p>'
      + '<div role="switch" aria-checked="false" tabindex="0">Beta features</div>'
      + '<button>Save</button></main>';
    const flip = (el) => el.setAttribute('aria-checked', String(el.getAttribute('aria-checked') !== 'true'));
    document.querySelector('button').addEventListener('click', (event) => flip(event.target));
    // Drawn anew on every change, as a framework does.
    const redraw = (event) => { const next = event.target.cloneNode(true); flip(next); next.addEventListener('click', redraw); event.target.replaceWith(next); };
    document.querySelector('#news').addEventListener('click', redraw);
    // One that asks before it changes.
    document.querySelectorAll('[role="switch"]')[1].addEventListener('click', () => document.querySelector('main').insertAdjacentHTML('beforeend', '<p>Are you sure?</p>'));
    return true;
  })()`);
  const before = (await agentOutline()).outline;
  const checkBox = (start, more) => fsbSend({ action: 'executeAction', tool: 'toggleCheckbox', params: { selector: outlineRef(before, start), ...more } });
  const answers = [];
  for (const [start, more] of [['switch "Compact view"'], ['checkbox "Newsletter"'], ['label "Gift wrap"'], ['label "Gift wrap"', { checked: true }]]) {
    const { success, checked, alreadyInState } = await checkBox(start, more);
    answers.push([start, success, checked, alreadyInState === true]);
  }
  assert.deepEqual(answers, [['switch "Compact view"', true, true, false], ['checkbox "Newsletter"', true, false, false], ['label "Gift wrap"', true, true, false], ['label "Gift wrap"', true, true, true]]);
  const kept = await checkBox('switch "Beta features"');
  assert.deepEqual([kept.success, kept.outcome, kept.error], [false, 'unknown', 'It was clicked, but it is still unchecked.']);
  const other = await checkBox('button "Save"');
  assert.match(other.error, /^Checkbox\/radio element not found/);
  assert.deepEqual(listedLines((await agentOutline()).outline).filter((line) => !line.includes('text "')), [
    '- switch "Compact view" [e] checked', '- checkbox "Newsletter" [e] unchecked', '- label "Gift wrap" [e] checked', '- switch "Beta features" [e] unchecked', '- button "Save" [e]'
  ]);
});

test('details: find matches the text beside a control too', { skip: !chrome }, async () => {
  await openPage(outlinePage);
  await setBody(`<ul>${['Ada', 'Grace', 'Edsger'].map(name => `<li>${name} <button>Edit</button> <button>Remove</button></li>`).join('')}</ul><a href="/grace">Grace's page</a>`);
  assert.deepEqual(await linesBelow({ find: 'grace' }), ['> 3 match "grace".', '- text "Grace"', '- button "Edit" [e]', '- button "Remove" [e]', "- link \"Grace's page\" [e]"]);
  assert.deepEqual(await linesBelow({ find: 'remove grace' }), ['> 1 match "remove grace".', '- text "Grace"', '- button "Remove" [e]']);
  assert.match((await outline({ find: 'remove grace' })).outline, /Nothing on the page matches/, 'an MCP client matches the element alone');
});

test('fill: small parts outside the main content are listed whole, and named', { skip: !chrome }, async () => {
  await openPage(outlinePage);
  const links = (count, name) => Array.from({ length: count }, (_, i) => `<a href="/${name}/${i + 1}">${name} ${i + 1}</a>`).join(' ');
  const page = (rows, menu) => `<header><a href="/">Shop</a><nav>${links(3, 'Menu')}</nav></header><nav aria-label="Everything">${links(menu, 'Topic')}</nav>
    <main><h1>List</h1>${links(rows, 'Item')}<div style="height:3000px"></div><nav aria-label="Pages"><a href="?p=1">1</a> <a href="?p=2">Next</a></nav></main>`;
  await setBody(page(2, 30));
  const lines = ['- link "Shop" [e] (header)', '- link "Menu 1" [e] (navigation)', '- link "Menu 2" [e] (navigation)', '- link "Menu 3" [e] (navigation)', '## List', '- link "Item 1" [e]', '- link "Item 2" [e]'];
  const pages = ['- link "1" [e] (navigation)', '- link "Next" [e] (navigation)'];
  const below = async options => (await linesBelow(options)).slice(1);   // under the note of what is left out
  assert.deepEqual(await linesBelow(), ['> Not listed: navigation (30). scope: "all" lists them; find searches them.', ...lines, ...pages], 'the long menu stays out');
  // A full main content keeps its lines, and what is on screen comes on top.
  await setBody(page(120, 30));
  let result = await agentOutline();
  assert.equal(result.elementCount, 84);
  assert.equal(result.outline.match(/link "Item \d+"/g).length, 80, 'the main content is as long as without them');
  assert.match(result.outline, /Shop.*\(header\)/);
  assert.doesNotMatch(result.outline, /"Next"/, 'the page numbers are off screen');
  await evaluate('window.scrollTo(0, document.body.scrollHeight)');
  result = await agentOutline();
  assert.deepEqual(plainLines(result.outline).slice(-2), pages, 'and listed once they are on it');
  // A limit the model gives is the limit, for the main content first. The
  // default is none, also when a model that fills in every argument sends it.
  await evaluate('window.scrollTo(0, 0)');
  assert.equal((await agentOutline({ maxItems: 80 })).elementCount, 84);
  assert.deepEqual((await below({ maxItems: 4 })).filter(line => line.startsWith('- ')), ['- link "Item 1" [e]', '- link "Item 2" [e]', '- link "Item 3" [e]', '- link "Item 4" [e]']);
  // Asked for one element, all of the page or a dialog, it adds nothing.
  await setBody(page(2, 3) + '<dialog><button>Close</button></dialog>');
  assert.deepEqual(await linesBelow({ within: 'main' }), ['## List', '- link "Item 1" [e]', '- link "Item 2" [e]', '- link "1" [e]', '- link "Next" [e]']);
  assert.doesNotMatch((await agentOutline({ scope: 'all' })).outline, /\((?:navigation|header)\)/);
  await evaluate(`document.querySelector('dialog').showModal()`);
  assert.deepEqual(listedLines((await agentOutline()).outline), ['- button "Close" [e]']);
});

test('#223 what the page hides from its user is not in the outline', { skip: !chrome }, async () => {
  await openPage(outlinePage);
  await evaluate(`(() => {
    const add = (html) => document.querySelector('main').insertAdjacentHTML('afterbegin', html);
    add('<button hidden>Hidden attribute</button>');
    add('<div aria-hidden="true"><button>Aria hidden</button></div>');
    add('<div inert><button>Inert</button></div>');
    add('<button style="visibility:hidden">Invisible</button>');
    add('<div style="display:none"><button>Not displayed</button></div>');
    add('<button style="opacity:0">Transparent</button>');
    add('<svg width="20" height="20"><a href="/shape"><rect width="20" height="20"></rect></a></svg>');
    add('<button id="shown">Shown</button>');
  })()`);
  const lines = listedLines((await outline()).outline);
  assert.ok(lines.includes('- button "Shown" [e]'));
  for (const name of ['Hidden attribute', 'Aria hidden', 'Inert', 'Invisible', 'Not displayed', 'Transparent', '/shape']) {
    assert.equal(lines.some(line => line.includes(name)), false, name);
  }
});

test('#223 the outline reaches into a web component and through its slot', { skip: !chrome }, async () => {
  await openPage(outlinePage);
  await evaluate(`(() => {
    customElements.define('late-form', class extends HTMLElement {});
    const host = document.createElement('late-form');
    host.innerHTML = '<button slot="note" id="slotted">Slotted button</button>';
    document.querySelector('main').prepend(host);
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = '<h3>Shadow section</h3><input id="shadow-name" aria-label="Shadow name">'
      + '<button id="shadow-go">Shadow go</button><slot name="note"></slot>';
  })()`);
  const result = await outline();
  const lines = plainLines(result.outline);
  const at = lines.indexOf('#### Shadow section');
  assert.ok(at > 0, result.outline);
  assert.deepEqual(lines.slice(at + 1, at + 4), ['- textbox "Shadow name" [e]', '- button "Shadow go" [e]', '- button "Slotted button" [e]']);
  assert.equal(lines.filter(line => line.includes('Slotted button')).length, 1);
  const typed = await fsbSend({ action: 'executeAction', tool: 'type', params: { selector: outlineRef(result.outline, 'textbox "Shadow name"'), text: 'Ada' } });
  assert.equal(typed.success, true, JSON.stringify(typed));
  assert.equal(await evaluate(`document.querySelector('late-form').shadowRoot.getElementById('shadow-name').value`), 'Ada');
  assert.deepEqual(listedLines((await outline({ within: 'late-form' })).outline),
    ['- textbox "Shadow name" [e] = "Ada"', '- button "Shadow go" [e]', '- button "Slotted button" [e]']);
});

test('#223 every link of a page laid out with tables has a ref', { skip: !chrome }, async () => {
  await openPage(`${layout}?page=news`);
  const result = await outline();
  const lines = listedLines(result.outline);
  for (const line of [
    '- link "Reader News" [e]', '- link "new" [e]', '- link "past" [e]', '- link "login" [e]',
    '- link "A story title that is longer than the forty characters a grid cell keeps" [e]',
    '- link "one.example" [e]', '- link "ada" [e]', '- link "Second story" [e]', '- link "Story below the screen" [e]',
  ]) assert.ok(lines.includes(line), `${line}\n${result.outline}`);
  assert.doesNotMatch(result.outline, /Not listed/);
});

test('#223 a heading that is one link, or sits inside one, is not said twice', { skip: !chrome }, async () => {
  await openPage(fixture);
  const lines = plainLines((await outline()).outline);
  // <h3><a>Book A</a></h3>: the link's line is the title.
  assert.ok(lines.includes('- link "Book A" [e]'), lines.join('\n'));
  assert.ok(!lines.some(line => /^#+ Book [ABZ]$/.test(line)), lines.join('\n'));
  assert.ok(lines.includes('## Order: Blue Mug'), lines.join('\n'));

  await openPage(outlinePage);
  await evaluate(`(() => {
    const main = document.querySelector('main');
    // A card that is one link around its title.
    const card = document.createElement('a');
    card.href = '/mugs/red';
    card.innerHTML = '<h3>Red mug</h3><span>12.00</span>';
    // A title link with more beside it under the same heading.
    const more = document.createElement('h3');
    more.innerHTML = '<a href="/mugs/green">Green mug</a> <button>Save</button>';
    // A title link the list will not keep, above a button it will.
    const far = document.createElement('h3');
    far.innerHTML = '<a href="/mugs/grey">Grey mug</a>';
    const buy = document.createElement('button');
    buy.textContent = 'Buy the grey mug';
    const red = document.createElement('button');
    red.textContent = 'Buy the red mug';
    main.prepend(card, red, more, far, buy);
  })()`);
  const cards = plainLines((await outline()).outline);
  // The card's title is in the link's name; it heads nothing of its own.
  const redAt = cards.indexOf('- link "Red mug 12.00" [e]');
  assert.ok(redAt > 0 && cards[redAt + 1] === '- button "Buy the red mug" [e]', cards.join('\n'));
  assert.ok(!cards.includes('#### Red mug'), cards.join('\n'));
  // The heading says more than its link here, so it stays.
  const green = cards.indexOf('#### Green mug Save');
  assert.ok(green > 0 && cards[green + 1] === '- link "Green mug" [e]' && cards[green + 2] === '- button "Save" [e]', cards.join('\n'));
  assert.ok(!cards.includes('#### Grey mug') && cards.includes('- link "Grey mug" [e]'), cards.join('\n'));
  // Cut down to the form controls, the grey link goes and its heading comes
  // back to say what the button under it belongs to.
  const cut = plainLines((await outline({ maxItems: 12 })).outline);
  assert.ok(!cut.includes('- link "Grey mug" [e]'), cut.join('\n'));
  const grey = cut.indexOf('#### Grey mug');
  assert.ok(grey > 0 && cut[grey + 1] === '- button "Buy the grey mug" [e]', cut.join('\n'));
});

test('#223 two links to one place under one name are listed once', { skip: !chrome }, async () => {
  await openPage(outlinePage);
  await evaluate(`(() => {
    const main = document.querySelector('main');
    const add = html => { const box = document.createElement('p'); box.innerHTML = html; main.prepend(box); return box; };
    // Listed last to first: each prepend goes above the one before.
    add('<a href="javascript:void(0)">More</a> <a href="javascript:void(0)">More</a>');
    add('<a href="#">Show</a> <a href="#">Show more</a>');
    add('<a href="/sale/1">Quick view</a> <a href="/sale/1">Green teapot</a>');
    add('<a href="/p/3" id="p3-a">Grey bowl</a> <a href="/p/3" id="p3-b">Grey bowl</a> <a href="/p/3" id="p3-c">Grey bowl</a>');
    add('<a href="/p/2"><span class="dot"></span></a> <a href="/p/2" id="p2-title">Blue plate</a>');
    add('<a href="/p/1" id="p1-picture"><img alt="A red kettle with a long name" width="16" height="16" src="data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA="></a> <a href="/p/1">A red kettle ...</a>');
  })()`);
  const first = await outline();
  const lines = listedLines(first.outline);
  assert.deepEqual(lines.slice(2, 11), [
    // The picture's name says more than the title cut short beside it.
    '- link "A red kettle with a long name" [e]',
    // A picture without a name gives way to the title.
    '- link "Blue plate" [e]',
    // Three of one name: the first.
    '- link "Grey bowl" [e]',
    // Two names for one place are two things to say.
    '- link "Quick view" [e]',
    '- link "Green teapot" [e]',
    // Links that go nowhere do what the page's code makes of them, which
    // one name says nothing about.
    '- link "Show" [e]',
    '- link "Show more" [e]',
    '- link "More" [e]',
    '- link "More" [e]',
  ], first.outline);
  assert.equal(first.elementCount, 18 + 9);
  assert.equal(first.totalElements, 18 + 9);
  // The one listed is the one its ref acts on.
  const kettle = await fsbSend({ action: 'executeAction', tool: 'getAttribute', params: { selector: outlineRef(first.outline, 'link "A red kettle with a long name"'), attribute: 'id' } });
  assert.equal(kettle.value, 'p1-picture', JSON.stringify(kettle));
  const plate = await fsbSend({ action: 'executeAction', tool: 'getAttribute', params: { selector: outlineRef(first.outline, 'link "Blue plate"'), attribute: 'id' } });
  assert.equal(plate.value, 'p2-title', JSON.stringify(plate));
  const bowl = await fsbSend({ action: 'executeAction', tool: 'getAttribute', params: { selector: outlineRef(first.outline, 'link "Grey bowl"'), attribute: 'id' } });
  assert.equal(bowl.value, 'p3-a', JSON.stringify(bowl));
  // find lists a twin once too, and alone when it is the only one that matches.
  assert.deepEqual(listedLines((await outline({ find: 'grey bowl' })).outline), ['- link "Grey bowl" [e]']);
  assert.deepEqual(listedLines((await outline({ find: 'kettle' })).outline), ['- link "A red kettle with a long name" [e]']);
  assert.deepEqual(listedLines((await outline({ find: 'kettle ...' })).outline), ['- link "A red kettle ..." [e]']);
  // A title cut short in its heading, with the whole of it on the picture
  // before: the picture's line says both.
  await evaluate(`(() => {
    const box = document.createElement('div');
    box.innerHTML = '<a href="/p/9"><img alt="The long way to a small angry planet" width="16" height="16" src="data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA="></a><h3><a href="/p/9">The long way to ...</a></h3><button>Add to basket</button>';
    document.querySelector('main').prepend(box);
  })()`);
  const book = plainLines((await outline()).outline);
  const at = book.indexOf('- link "The long way to a small angry planet" [e]');
  assert.ok(at > 0 && book[at + 1] === '- button "Add to basket" [e]', book.join('\n'));
  assert.ok(!book.some(line => line.includes('The long way to ...')), book.join('\n'));
  // Asked for by itself, the twin is there.
  assert.deepEqual(listedLines((await outline({ within: '#p3-b' })).outline), ['- link "Grey bowl" [e]']);
});

test('#223 names come from a title inside an icon, and a one-pixel link is left out', { skip: !chrome }, async () => {
  await openPage(outlinePage);
  await evaluate(`(() => {
    const main = document.querySelector('main');
    const vote = document.createElement('a');
    vote.href = '/vote?id=1';
    vote.innerHTML = '<span class="dot" title="upvote"></span>';
    const skip = document.createElement('a');
    skip.href = '#main';
    skip.textContent = 'Skip to content';
    skip.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(1px,1px,1px,1px)';
    main.prepend(skip, vote);
  })()`);
  const lines = listedLines((await outline()).outline);
  assert.ok(lines.includes('- link "upvote" [e]'), lines.join('\n'));
  assert.ok(!lines.some(line => line.includes('Skip to content')), lines.join('\n'));
  // find does not list it either: it is not part of the page as it shows.
  assert.equal((await outline({ find: 'skip to content' })).elementCount, 0);
});

test('#223 refs of elements that left the page are given up before the outline runs out of them', { skip: !chrome }, async () => {
  await openPage(outlinePage);
  const grow = count => evaluate(`(() => {
    const box = document.createElement('div');
    box.className = 'batch';
    for (let i = 0; i < ${count}; i++) { const b = document.createElement('button'); b.textContent = 'Row ' + i; box.append(b); }
    document.querySelector('main').append(box);
  })()`);
  // More elements than an outline can name: the page says how many it left.
  await grow(3100);
  const full = await outline({ find: 'row' });
  assert.match(full.outline, /^> The page has \d+ more elements than an outline can name; they are not listed\.$/m);
  const kept = outlineRef((await outline({ find: 'place order' })).outline, 'button "Place order"');
  const gone = outlineRef(full.outline, 'button "Row 0"');
  assert.ok(kept && gone, full.outline.slice(0, 400));
  // The page redraws its list. The rows that left give their refs up, so the
  // new ones are named, and nothing that stayed changes its ref.
  await evaluate(`document.querySelector('.batch').remove()`);
  await grow(40);
  const redrawn = await outline({ find: 'row 39' });
  assert.doesNotMatch(redrawn.outline, /more elements than an outline can name/);
  const fresh = outlineRef(redrawn.outline, 'button "Row 39"');
  assert.ok(fresh && Number(fresh.slice(1)) > 3000, redrawn.outline);
  assert.equal(outlineRef((await outline({ find: 'place order' })).outline, 'button "Place order"'), kept);
  const clicked = await fsbSend({ action: 'executeAction', tool: 'getAttribute', params: { selector: fresh, attribute: 'class' } });
  assert.equal(clicked.success, true, JSON.stringify(clicked));
  const stale = await fsbSend({ action: 'executeAction', tool: 'click', params: { selector: gone } });
  assert.equal(stale.success, false);
  assert.equal(stale.refStale, true, JSON.stringify(stale));
});

// ---- frames (#223, behind the stored flag fsbMcpFrames) --------------------
//
// Asked to (frames: true), the outline lists a frame as a line of its own and
// says which of the window's frames it is. The frame's own content script
// outlines the frame (asFrame); the background puts the two together
// (tests/mcp-frames.test.js).

// Adds frames to the page. Each: [where, place, attributes, css], where is a
// selector and place one of before, after, append.
const addFrames = frames => evaluate(`(() => {
  for (const [where, place, attrs, css] of ${JSON.stringify(frames)}) {
    const frame = document.createElement('iframe');
    for (const [name, value] of Object.entries(attrs)) frame.setAttribute(name, value);
    frame.srcdoc = '<button>Inside</button>';
    frame.style.cssText = css || 'width:300px;height:90px';
    const anchor = document.querySelector(where);
    if (place === 'append') anchor.append(frame); else anchor[place](frame);
  }
})()`);
const frameLines = text => text.split('\n').filter(line => /^- frame\b/.test(line));

test('#223 asked to, the outline lists a frame at its place on the page', { skip: !chrome }, async () => {
  await openPage(outlinePage);
  const before = await outline();
  await addFrames([
    // A pixel and a hidden frame take a place among the window's frames and
    // no line of the outline.
    ['#ship', 'after', {}, 'width:1px;height:1px;border:0'],
    ['#card', 'before', { title: 'Card details' }],
    ['#card', 'before', { name: 'map' }, 'width:300px;height:90px;display:none'],
    ['#card', 'after', { 'aria-label': 'Reviews' }],
    ['#far', 'after', {}],
    ['footer', 'append', { title: 'Newsletter' }],
  ]);

  // Not asked: the outline is the one it was, and says frames were skipped.
  const without = await outline();
  assert.equal(without.outline, before.outline);
  assert.equal(without.frames, undefined);
  assert.equal(without.framesSkipped?.count, 4, JSON.stringify(without.framesSkipped));
  assert.match(without.note, /4 frames that FSB does not read/);

  const result = await outline({ frames: true });
  const lines = plainLines(result.outline);
  assert.deepEqual(frameLines(result.outline), [
    '- frame "Card details" [frame:1]',
    '- frame "Reviews" [frame:3]',
    '- frame [frame:4]',
  ], result.outline);
  const at = lines.indexOf('- frame "Card details" [frame:1]');
  assert.deepEqual(lines.slice(at - 1, at + 3), [
    '### Your basket',
    '- frame "Card details" [frame:1]',
    '- link "Blue mug" [e]',
    '- frame "Reviews" [frame:3]',
  ], 'in the order the page shows them');
  assert.deepEqual(lines.slice(-2), ['- button "Back to top" [e]', '- frame [frame:4]']);
  assert.deepEqual(result.frames, [
    { index: 1, name: 'Card details', placed: true },
    { index: 3, name: 'Reviews', placed: true },
    { index: 4, name: '', placed: true },
  ]);
  // A frame is not an element: the counts are the page's own.
  assert.equal(result.elementCount, before.elementCount);
  assert.equal(result.totalElements, before.totalElements);
  // The background says what it could not read; the page does not.
  assert.equal(result.framesSkipped, undefined);
  assert.equal(result.note, undefined);
  // Every line but the frames' is the line it was.
  assert.deepEqual(lines.filter(line => !line.startsWith('- frame')), plainLines(before.outline));

  // read_page is told the same way that its frames are read.
  assert.equal((await readPage({ full: true })).framesSkipped?.count, 4);
  const read = await readPage({ full: true, frames: true });
  assert.equal(read.framesSkipped, undefined);
  assert.doesNotMatch(String(read.note || ''), /frame/);

  // The footer's frame is listed with the footer.
  const all = await outline({ frames: true, scope: 'all' });
  assert.deepEqual(frameLines(all.outline).slice(-1), ['- frame "Newsletter" [frame:5]']);
  assert.equal(all.frames.length, 4);

  // Inside one element, the frames inside it. A frame's place is the order
  // the window took its frames in, not where it sits on the page: this one
  // is the first on the page and the seventh of the window.
  await addFrames([['#name', 'after', { title: 'Address finder' }]]);
  const inForm = await outline({ frames: true, within: '#ship' });
  assert.deepEqual(frameLines(inForm.outline), ['- frame "Address finder" [frame:6]']);
  assert.deepEqual(inForm.frames, [{ index: 6, name: 'Address finder', placed: true }]);
  assert.equal(await evaluate(`window[6] === document.querySelector('iframe[title="Address finder"]').contentWindow`), true);
});

test('#223 a page of nothing but a frame is not called empty', { skip: !chrome }, async () => {
  await openPage(outlinePage);
  await evaluate(`document.querySelector('main').innerHTML = '<h1>Pay</h1>'`);
  assert.match((await outline({ frames: true, within: 'main' })).outline, /^> No element to act on is listed here\.$/m);
  await addFrames([['main', 'append', { title: 'Card details' }]]);
  const result = await outline({ frames: true, within: 'main' });
  assert.doesNotMatch(result.outline, /No element to act on/);
  assert.deepEqual(frameLines(result.outline), ['- frame "Card details" [frame:0]']);
});

test('#223 the outline lists eight frames and counts the rest', { skip: !chrome }, async () => {
  await openPage(outlinePage);
  await addFrames(Array.from({ length: 10 }, (_, i) => ['#far', 'before', { title: 'Widget ' + i }]));
  const result = await outline({ frames: true });
  assert.deepEqual(frameLines(result.outline), Array.from({ length: 8 }, (_, i) => `- frame "Widget ${i}" [frame:${i}]`));
  assert.match(result.outline, /^> 2 more frames are not listed\.$/m);
  assert.deepEqual(result.frames.map(frame => frame.index), [0, 1, 2, 3, 4, 5, 6, 7]);
});

test('#223 with a modal dialog open the frames listed are the dialog\'s', { skip: !chrome }, async () => {
  await openPage(outlinePage);
  await addFrames([['#card', 'before', { title: 'Reviews' }], ['#yes', 'before', { title: 'Are you human?' }]]);
  await evaluate(`document.getElementById('confirm').showModal()`);
  const result = await outline({ frames: true });
  assert.deepEqual(frameLines(result.outline), ['- frame "Are you human?" [frame:1]']);
  assert.deepEqual(result.frames, [{ index: 1, name: 'Are you human?', placed: true }]);
});

test('#223 find and diff name the frames and leave their lines to the background', { skip: !chrome }, async () => {
  await openPage(outlinePage);
  await addFrames([['#card', 'before', { title: 'Card details' }], ['footer', 'append', { title: 'Newsletter' }]]);
  const both = [{ index: 0, name: 'Card details', placed: false }, { index: 1, name: 'Newsletter', placed: false }];
  // find searches the whole page, so every frame may hold a match.
  const found = await outline({ frames: true, find: 'place order' });
  assert.deepEqual(frameLines(found.outline), []);
  assert.deepEqual(found.frames, both);
  const none = await outline({ frames: true, find: 'zebra' });
  assert.match(none.outline, /^> Nothing on the page matches "zebra"\. /m);
  assert.deepEqual(none.frames, both);
  // Inside one element, only the frames inside it.
  const inForm = await outline({ frames: true, find: 'name', within: '#ship' });
  assert.deepEqual(inForm.frames, []);
  const changed = await outline({ frames: true, diff: true });
  assert.match(changed.outline, /^> No element changed since the last outline\.$/m);
  assert.deepEqual(frameLines(changed.outline), []);
  assert.deepEqual(changed.frames, both);
  // Without the option neither names a frame.
  assert.equal((await outline({ find: 'place order' })).frames, undefined);
  assert.equal((await outline({ diff: true })).frames, undefined);
});

test('#223 a frame outlines itself without a title, all of it, with its name in every ref', { skip: !chrome }, async () => {
  await openPage(outlinePage);
  const own = await outline({ scope: 'all' });
  const asFrame = await outline({ asFrame: true, refPrefix: 'f12' });
  assert.equal(asFrame.success, true, JSON.stringify(asFrame));
  assert.deepEqual(asFrame.outline.split('\n'),
    own.outline.split('\n').slice(2).map(line => line.replace(/\[(e\d+)\]/g, '[f12$1]')),
    'the page as scope "all" lists it, less the title and URL lines');
  const refs = asFrame.outline.match(/\[[a-z]*\d*e\d+\]/g);
  assert.ok(refs.length > 20 && refs.every(ref => /^\[f12e\d+\]$/.test(ref)), asFrame.outline);
  assert.equal(asFrame.elementCount, own.elementCount);

  // The element's own ref, which the background sends on, acts on it.
  const ref = asFrame.outline.match(/textbox "Full name" \[f12(e\d+)\]/)[1];
  const typed = await fsbSend({ action: 'executeAction', tool: 'type', params: { selector: ref, text: 'Ada' } });
  assert.equal(typed.success, true, JSON.stringify(typed));
  assert.equal(await evaluate(`document.querySelector('#name').value`), 'Ada');
  // diff inside a frame writes the same refs.
  const diff = await outline({ asFrame: true, refPrefix: 'f12', diff: true });
  assert.equal(diff.outline, `> Since the last outline: 0 added (+), 1 changed (~), 0 gone (-).\n~ textbox "Full name" [f12${ref}] = "Ada" required`);

  // Only a frame's own name goes in front of a ref, and only for a frame.
  for (const options of [{ asFrame: true, refPrefix: 'x1' }, { asFrame: true, refPrefix: 'f12e' }, { asFrame: true, refPrefix: 'f1 ' }, { asFrame: true }]) {
    const plain = await outline(options);
    assert.match(plain.outline, /^- searchbox "Search the shop" \[e\d+\]$/m, JSON.stringify(options));
    assert.doesNotMatch(plain.outline, /^# /m);
  }
  const page = await outline({ refPrefix: 'f12' });
  assert.match(page.outline, /^# Outline shop\n/);
  assert.match(page.outline, /^- searchbox "Search the shop" \[e\d+\]$/m);
});

// The content scripts inside a frame, loaded there as the background loads
// them (chrome.scripting.executeScript with the frame's id). The frame gets
// the fixture's stand-ins for the extension APIs, which keep what was sent.
const STAND_INS = `
  window.__fsbListeners = [];
  window.__sent = [];
  window.__ports = 0;
  window.chrome = Object.assign(window.chrome || {}, {
    runtime: {
      id: 'fixture', lastError: null,
      onMessage: { addListener: fn => window.__fsbListeners.push(fn), removeListener() {} },
      sendMessage: message => { window.__sent.push(message && message.action); return Promise.resolve(); },
      connect: () => {
        window.__ports++;
        return { name: 'content-script', onMessage: { addListener() {} }, onDisconnect: { addListener() {} }, postMessage() {}, disconnect() {} };
      },
      getURL: p => p, getManifest: () => ({ version: '0' })
    },
    storage: { local: { get: async () => ({}), set: async () => {} }, onChanged: { addListener() {} } }
  });
  window.__FSB_COOKIE_DISMISSED__ = true;
  // Resolves with the answer, or with 'silent' when no listener gave one. A
  // listener that will answer later returns true, as in Chrome, and that answer
  // is waited for: a click takes 300 ms at the least, and took over 400 on a
  // busy CI runner. An action gives up after 10 s and says so, hence the 15.
  window.fsbAsk = request => new Promise(resolve => {
    const returned = window.__fsbListeners.map(listener => listener(request, { id: 'fixture' }, resolve));
    setTimeout(() => resolve('silent'), returned.includes(true) ? 15000 : 400);
  });
`;

test('#223 inside a frame the content scripts answer only what is sent to the frame by name', { skip: !chrome }, async () => {
  // The top document, with the same stand-ins: it opens a port and says it is ready.
  await openPage(outlinePage, STAND_INS);
  await sleep(300);
  assert.equal(await evaluate('window.__ports'), 1, 'the page opens its port');
  assert.equal(await evaluate(`window.__sent.includes('contentScriptReady')`), true, 'the page says it is ready');

  await evaluate(`new Promise(resolve => {
    const frame = document.createElement('iframe');
    frame.id = 'pay';
    frame.title = 'Card details';
    frame.style.cssText = 'width:300px;height:120px';
    // A short document with a consent banner of its own, as a payment or
    // consent frame is.
    frame.srcdoc = '<h2>Card details</h2><button id="pay" onclick="this.textContent = &quot;Paid, thank you very much&quot;">Pay now</button>'
      + '<p>1</p><p>2</p><p>3</p><p>4</p>'
      + '<div id="onetrust-banner-sdk" style="position:fixed;bottom:0;left:0">We use cookies. <button id="onetrust-reject-all-handler" onclick="window.rejected = true">Reject all</button></div>';
    frame.addEventListener('load', resolve);
    document.querySelector('#card').before(frame);
  })`);
  await evaluate(`window.frames[0].eval(${JSON.stringify(STAND_INS)}); window.frames[0].__FSB_COOKIE_DISMISSED__ = false; 0`);
  for (const source of contentScripts) await evaluate(`window.frames[0].eval(${JSON.stringify(source + '\n;0')}); 0`);
  assert.equal(await evaluate('window.frames[0].__fsbListeners.length > 0 && !!window.frames[0].FSB?.tools'), true, 'content scripts loaded in the frame');
  const ask = request => evaluate(`window.frames[0].fsbAsk(${JSON.stringify(request)})`);

  // A message sent to the tab at large is the top document's to answer.
  assert.equal(await ask({ action: 'getOutline', options: {} }), 'silent');
  assert.equal(await ask({ action: 'readPage', params: { full: true } }), 'silent');
  assert.equal(await ask({ action: 'executeAction', tool: 'click', params: { selector: '#pay' } }), 'silent');
  assert.equal(await evaluate(`window.frames[0].document.querySelector('#pay').textContent`), 'Pay now', 'and nothing was clicked');

  // Sent to the frame by name, it answers as a frame.
  const inner = await ask({ action: 'getOutline', options: { asFrame: true, refPrefix: 'f5', frames: true }, _fsbFrame: true });
  assert.equal(inner.success, true, JSON.stringify(inner));
  assert.equal(inner.outline, '### Card details\n- button "Pay now" [f5e1]\n- button "Reject all" [f5e2]');
  assert.deepEqual(inner.frames, []);
  const read = await ask({ action: 'readPage', params: { full: true, scope: 'all', frames: true }, _fsbFrame: true });
  assert.match(read.text, /Card details/);
  assert.equal(read.framesSkipped, undefined);
  // A frame is short by nature: its read does not wait for more to come.
  assert.equal(read.stabilityWaited, false);
  const clicked = await ask({ action: 'executeAction', tool: 'click', params: { selector: 'e1' }, source: 'mcp-manual', _fsbFrame: true });
  assert.equal(clicked.success, true, JSON.stringify(clicked));
  assert.equal(await evaluate(`window.frames[0].document.querySelector('#pay').textContent`), 'Paid, thank you very much');
  // Neither the read nor the click answered the frame's cookie banner: in a
  // frame FSB does what it is asked and nothing of its own.
  assert.equal(await evaluate('window.frames[0].rejected'), undefined);

  // The tab's port, ready signal and change notices stay the top document's.
  await evaluate(`(() => { for (let i = 0; i < 30; i++) window.frames[0].document.body.append(document.createElement('p')); })()`);
  await sleep(700);
  assert.equal(await evaluate('window.frames[0].__ports'), 0, 'no port from the frame');
  assert.deepEqual(await evaluate('window.frames[0].__sent'), [], 'nothing sent to the background from the frame');

  // The page's outline names the frame the same script answers for.
  const page = await fsbSend({ action: 'getOutline', options: { frames: true } });
  assert.deepEqual(page.frames, [{ index: 0, name: 'Card details', placed: true }]);
});

// --- The page in results (#195): the outline another call's result carries ---

const farElements = `(() => {
  const far = document.createElement('div');
  for (let i = 1; i <= 150; i++) {
    const link = document.createElement('a');
    link.href = '/far/' + i;
    link.textContent = 'Far link ' + i;
    const button = document.createElement('button');
    button.textContent = 'Far button ' + i;
    far.append(link, ' ', button, ' ');
  }
  document.querySelector('main').append(far);
})()`;

test('#195 bare leaves the title and the URL to the result that carries the outline', { skip: !chrome }, async () => {
  await openPage(outlinePage);
  const whole = await outline();
  const bare = await outline({ bare: true });
  assert.equal(whole.outline.split('\n')[0], '# Outline shop');
  assert.match(whole.outline.split('\n')[1], /^> URL: \S+ \| Scroll: top, more below$/);
  // What the page says of its own state stays: where it is scrolled to, and
  // what has the focus.
  assert.deepEqual(bare.outline.split('\n'), ['> Scroll: top, more below', ...whole.outline.split('\n').slice(2)]);
  await evaluate(`document.querySelector('#name').focus()`);
  const focused = await outline({ bare: true });
  assert.match(focused.outline.split('\n')[0], /^> Scroll: top, more below \| Focus: e\d+$/);
  assert.equal(focused.outline.includes('URL:'), false);
  assert.equal(focused.outline.includes('# Outline shop'), false);
  // A frame's outline has neither line to begin with.
  assert.equal((await outline({ asFrame: true, refPrefix: 'f3', bare: true })).outline, (await outline({ asFrame: true, refPrefix: 'f3' })).outline);
});

test('#195 an outline for a result fits the characters it is given, the screen and the fields first', { skip: !chrome }, async () => {
  await openPage(outlinePage);
  await evaluate(farElements);
  const unlimited = await outline({ bare: true });
  assert.equal(listedLines(unlimited.outline).length, 80);
  assert.ok(unlimited.outline.length > 1500);
  for (const maxChars of [1500, 800, 400]) {
    const result = await outline({ bare: true, maxChars });
    const lines = listedLines(result.outline);
    assert.ok(result.outline.length <= maxChars, `${result.outline.length} characters for ${maxChars}`);
    assert.ok(lines.length >= 2 && lines.length < 80, `${lines.length} lines for ${maxChars}`);
    assert.equal(result.elementCount, lines.length);
    assert.equal(result.totalElements, 318);
    assert.equal(result.truncated, true);
    assert.match(result.outline, new RegExp(`^> ${lines.length} of 318 elements are listed, those on screen and the form controls first\\. get_page_snapshot lists the rest \\(max_items, find, within\\)\\.$`, 'm'));
    assert.ok(lines.includes('- searchbox "Search the shop" [e]'), 'a field on screen is kept');
    assert.equal(lines.filter(line => line.startsWith('- link "Far link')).length, 0);
  }
  // Most of the room is used: the limit is not met by listing next to nothing.
  assert.ok((await outline({ bare: true, maxChars: 1500 })).outline.length > 1000);
  // A page that fits is listed whole, as without a limit.
  await openPage(outlinePage);
  const small = await outline({ bare: true });
  // A page with fewer elements than max_items is cut by the same rule: what
  // is on screen before what is not, wherever it stands in the document.
  await evaluate(`document.querySelector('main').prepend(Object.assign(document.createElement('button'), {
    textContent: 'First in the document, far down the page', style: 'position:absolute;top:9000px'
  }))`);
  const few = await outline({ bare: true, maxChars: 420 });
  assert.ok(few.totalElements < 80 && few.elementCount < few.totalElements, `${few.elementCount} of ${few.totalElements}`);
  assert.ok(few.outline.length <= 420);
  assert.equal(few.outline.includes('First in the document'), false, 'off screen, so not among the few kept');
  assert.ok(listedLines(few.outline).includes('- searchbox "Search the shop" [e]'));
  await openPage(outlinePage);
  assert.equal((await outline({ bare: true, maxChars: 3000 })).outline, small.outline);
  // Too small a limit to hold a page is not a limit.
  assert.equal((await outline({ bare: true, maxChars: 50 })).outline, small.outline);
  // A list of its own says how to see more: a limit of characters is not
  // raised by max_items. What find matches keeps to it as well.
  await evaluate(farElements);
  const own = await outline({ maxChars: 1500 });
  assert.ok(own.outline.length <= 1500);
  assert.match(own.outline, /are listed, those on screen and the form controls first\. For the rest: find, within, or scroll\.$/m);
  assert.match((await outline({ maxChars: 12000 })).outline, /^> 80 of 318 .* For the rest: max_items \(200 at most\), find, within, or scroll\.$/m);
  const matching = await outline({ find: 'far', maxItems: 200, maxChars: 1500 });
  assert.ok(matching.outline.length <= 1500 && matching.outline.length > 1000, `${matching.outline.length} characters`);
  assert.match(matching.outline, new RegExp(`^> ${matching.totalElements} match "far"; the first ${matching.elementCount} are listed\\.$`, 'm'));
  await openPage(outlinePage);
  // Every ref of the page is still good, listed or not.
  await evaluate(farElements);
  const cut = await outline({ bare: true, maxChars: 800 });
  assert.equal(listedLines(cut.outline).some(line => line.includes('Far button 140')), false);
  const found = await outline({ find: 'Far button 140' });
  const ref = outlineRef(found.outline, 'button "Far button 140"');
  assert.equal(await evaluate(`FSB.resolveRef(${JSON.stringify(ref)}).textContent`), 'Far button 140');
});

test('#195 a diff for a result says which text is new on the page', { skip: !chrome }, async () => {
  await openPage(outlinePage);
  // A paragraph the page has from the start is never new, however long.
  await evaluate(`document.querySelector('main').append(Object.assign(document.createElement('p'), {
    textContent: 'Orders placed before two in the afternoon leave the same day, and every parcel can be followed from the moment it is handed over.'
  }))`);
  await outline({ texts: true });
  assert.deepEqual(plainLines((await outline({ diff: true, texts: true })).outline).slice(2), ['> No element changed since the last outline.']);
  await evaluate(`(() => {
    const note = document.createElement('p');
    note.id = 'note';
    note.textContent = 'Your order   was placed. Thank you!';
    const again = document.createElement('button');
    again.textContent = 'Order again';
    document.querySelector('main').append(note, again);
  })()`);
  const changed = await outline({ diff: true, texts: true });
  assert.deepEqual(plainLines(changed.outline).slice(2), [
    '> Since the last outline: 1 added (+), 0 changed (~), 0 gone (-), 1 new line of text.',
    '+ button "Order again" [e]',
    '+ text "Your order was placed. Thank you!"',
  ], 'the new text once, and not the name of the new button again');
  assert.equal(changed.elementCount, 1, 'text is not an element');
  // Text alone is a change worth saying.
  await evaluate(`document.querySelector('#note').textContent = 'Card "declined": try another'`);
  const text = await outline({ diff: true, texts: true });
  assert.deepEqual(plainLines(text.outline).slice(2), [
    '> Since the last outline: 0 added (+), 0 changed (~), 0 gone (-), 1 new line of text.',
    `+ text "Card 'declined': try another"`,
  ]);
  assert.equal(text.mode, 'diff');
  // Text that left is not listed, and the two buttons that now stand on one
  // line ("Back to top Order again") are not new text.
  await evaluate(`document.querySelector('#note').remove()`);
  assert.deepEqual(plainLines((await outline({ diff: true, texts: true })).outline).slice(2), ['> No element changed since the last outline.']);
  // Nor is text the page had and puts on one line with a new element.
  await evaluate(`(() => {
    const total = document.createElement('p');
    total.id = 'total';
    total.textContent = 'Total: 12.00';
    document.querySelector('main').append(total);
  })()`);
  assert.equal(plainLines((await outline({ diff: true, texts: true })).outline).slice(2)[1], '+ text "Total: 12.00"');
  await evaluate(`document.querySelector('#total').append(' ', Object.assign(document.createElement('button'), { textContent: 'Pay' }))`);
  assert.deepEqual(plainLines((await outline({ diff: true, texts: true })).outline).slice(2), [
    '> Since the last outline: 1 added (+), 0 changed (~), 0 gone (-).',
    '+ button "Pay" [e]',
  ]);
  await evaluate(`document.querySelector('#total').remove()`);
  await outline({ texts: true });
  // A value typed into a field is its element's change, not new text.
  await evaluate(`document.querySelector('#name').value = 'Ada Lovelace'`);
  assert.deepEqual(plainLines((await outline({ diff: true, texts: true })).outline).slice(2), [
    '> Since the last outline: 0 added (+), 1 changed (~), 0 gone (-).',
    '~ textbox "Full name" [e] = "Ada Lovelace" required',
  ]);
  // A stray character (a separator, a close mark) is not text worth a line.
  await evaluate(`document.querySelector('main').append(Object.assign(document.createElement('p'), { textContent: '\u00d7' }))`);
  assert.deepEqual(plainLines((await outline({ diff: true, texts: true })).outline).slice(2), ['> No element changed since the last outline.']);
  // Eight lines at most, and how many more there are.
  await evaluate(`(() => {
    for (let i = 1; i <= 11; i++) {
      const line = document.createElement('p');
      line.textContent = 'Log line number ' + i;
      document.querySelector('main').append(line);
    }
  })()`);
  const many = plainLines((await outline({ diff: true, texts: true })).outline).slice(2);
  assert.equal(many[0], '> Since the last outline: 0 added (+), 0 changed (~), 0 gone (-), 11 new lines of text.');
  assert.deepEqual(many.slice(1, 9), [1, 2, 3, 4, 5, 6, 7, 8].map(i => `+ text "Log line number ${i}"`));
  assert.equal(many[9], '> 3 more lines of new text; read_page reads the page.');
  assert.equal(many.length, 10);
});

test('#195 text is compared only between outlines that both noted it', { skip: !chrome }, async () => {
  await openPage(outlinePage);
  // An outline that did not note the text leaves nothing to compare with.
  await outline();
  await evaluate(`document.querySelector('main').append(Object.assign(document.createElement('p'), { textContent: 'Saved a moment ago' }))`);
  assert.deepEqual(plainLines((await outline({ diff: true, texts: true })).outline).slice(2), ['> No element changed since the last outline.']);
  // Without texts a diff is what it was: elements only.
  await evaluate(`document.querySelector('main').append(Object.assign(document.createElement('p'), { textContent: 'Saved again' }))`);
  assert.deepEqual(plainLines((await outline({ diff: true })).outline).slice(2), ['> No element changed since the last outline.']);
});

test('#195 a diff for a result fits its characters and keeps room for the new text', { skip: !chrome }, async () => {
  await openPage(outlinePage);
  await outline({ texts: true });
  await evaluate(farElements);
  await evaluate(`document.querySelector('main').append(Object.assign(document.createElement('p'), { textContent: 'One hundred and fifty more were found, and each of them is listed further down this page' }))`);
  const result = await outline({ diff: true, texts: true, bare: true, maxChars: 900 });
  assert.ok(result.outline.length <= 900, `${result.outline.length} characters`);
  assert.equal(plainLines(result.outline)[0], '> Scroll: top, more below');
  const lines = plainLines(result.outline).slice(1);
  assert.equal(lines[0], '> Since the last outline: 300 added (+), 0 changed (~), 0 gone (-), 1 new line of text.');
  const added = lines.filter(line => /^\+ (link|button) /.test(line));
  assert.ok(added.length >= 10 && added.length < 300, `${added.length} element lines`);
  assert.equal(lines[1 + added.length], `> ${300 - added.length} more changes are not listed; take a whole outline.`);
  assert.equal(lines[2 + added.length], '+ text "One hundred and fifty more were found, and each of them is listed further down this page"');
  assert.equal(lines.length, 3 + added.length);
  assert.equal(result.elementCount, added.length);
  assert.equal(result.totalElements, 300);
});

test('#195 a markdown snapshot asked to notes the page for the next diff', { skip: !chrome }, async () => {
  await openPage(outlinePage);
  const taken = await fsbSend({ action: 'getMarkdownSnapshot', options: { baseline: true } });
  const nameRef = refFor(taken.markdownSnapshot, 'textbox "Full name"');
  assert.ok(nameRef, taken.markdownSnapshot);
  await evaluate(`(() => {
    document.querySelector('#name').value = 'Ada';
    document.querySelector('main').append(Object.assign(document.createElement('p'), { textContent: 'Saved a moment ago' }));
  })()`);
  const diff = await outline({ diff: true, texts: true });
  assert.deepEqual(plainLines(diff.outline).slice(2), [
    '> Since the last outline: 0 added (+), 1 changed (~), 0 gone (-), 1 new line of text.',
    '~ textbox "Full name" [e] = "Ada" required',
    '+ text "Saved a moment ago"',
  ]);
  assert.ok(diff.outline.includes(`~ textbox "Full name" [${nameRef}]`), 'under the ref the snapshot gave it');
  // The snapshot itself is what it was without the note.
  await openPage(outlinePage);
  const plainSnapshot = await snapshot();
  await openPage(outlinePage);
  const noted = await fsbSend({ action: 'getMarkdownSnapshot', options: { baseline: true } });
  assert.equal(noted.markdownSnapshot, plainSnapshot.markdownSnapshot);
  assert.equal(noted.elementCount, plainSnapshot.elementCount);
});

test('#195 an outline asked for after its call gave up on it is not taken', { skip: !chrome }, async () => {
  await openPage(outlinePage);
  await outline();
  await evaluate(`document.querySelector('#name').value = 'Ada'`);
  const late = await outline({ diff: true, notAfter: Date.now() - 50 });
  assert.equal(late.success, false);
  assert.equal(late.late, true);
  assert.equal(late.outline, undefined);
  // The comparison it would have moved is still the first outline's.
  const diff = await outline({ diff: true, notAfter: Date.now() + 60000 });
  assert.deepEqual(plainLines(diff.outline).slice(2), [
    '> Since the last outline: 0 added (+), 1 changed (~), 0 gone (-).',
    '~ textbox "Full name" [e] = "Ada" required',
  ]);
});
