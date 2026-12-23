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

const chrome = [process.env.FSB_CHROME_BIN,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium'].find(value => value && existsSync(value));
const fixture = new URL('./fixtures/read-tools.html', import.meta.url).href;
const layout = new URL('./fixtures/read-layout.html', import.meta.url).href;
const extensionRoot = new URL('../extension/', import.meta.url);
const background = readFileSync(new URL('background.js', extensionRoot), 'utf8');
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

async function openPage(url) {
  await browser.send('Page.navigate', { url });
  for (let i = 0; i < 100; i++) {
    if (await evaluate(`document.readyState === 'complete' && !!window.fsbSend`).catch(() => false)) break;
    await sleep(100);
  }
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
  assert.equal((await autopilotRead()).text, all.text, 'the autopilot action still reads everything');
  assert.equal((await autopilotRead({ scope: 'main' })).text, main.text, 'unless it is asked for the main content');
  assert.equal((await readPage({ selector: 'footer' })).text, 'Corner Shop, 1 High Street', 'a named part is read as it is');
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
