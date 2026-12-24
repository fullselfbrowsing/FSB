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

test('#223 links: true adds where each link goes', { skip: !chrome }, async () => {
  await openPage(outlinePage);
  const lines = listedLines((await outline({ links: true })).outline);
  assert.ok(lines.includes('- link "Blue mug" [e] -> #mug'), lines.join('\n'));
  assert.ok(lines.includes('- link "Help" [e] -> /help'), lines.join('\n'));
  assert.ok(lines.includes('- link [e] -> /terms'), 'a link without a name says where it goes once');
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
