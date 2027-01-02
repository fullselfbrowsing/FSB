// Real-Chrome regressions for #156 and #157, on the shapes from the reporter's
// fixtures (#146). The page loads the real content scripts and messages reach
// messaging.js's own listeners, so the snapshot, ref resolution and readiness
// paths run unmodified. The execute_js guard runs exactly as
// chrome.scripting.executeScript would inject it.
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
const { fsbRunGuardedPageScript } = require('../extension/ai/tool-executor.js');
const { readWorkerSource } = require('./helpers/worker-source.js');

const chrome = [process.env.FSB_CHROME_BIN,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium'].find(value => value && existsSync(value));
const fixture = new URL('./fixtures/autopilot-guards.html', import.meta.url).href;

let browser = null;

async function launch() {
  const profile = mkdtempSync(join(tmpdir(), 'fsb-autopilot-guards-'));
  const child = spawn(chrome, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--use-mock-keychain',
    '--remote-debugging-port=0', `--user-data-dir=${profile}`, fixture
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
    target = pages.find(page => page.type === 'page' && page.url.includes('autopilot-guards'));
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
const snapshot = async () => (await fsbSend({ action: 'getMarkdownSnapshot', options: {} })).markdownSnapshot;
const refFor = (markdown, pattern) => (markdown.match(new RegExp('`(e\\d+): ' + pattern)) || [])[1];
const runPageScript = (code, mode = 'eval') => evaluate(
  `(${fsbRunGuardedPageScript.toString()})(${JSON.stringify(code)}, ${JSON.stringify(mode)})`);

before(async () => {
  if (chrome) browser = await launch();
});

after(async () => {
  await browser?.close();
});

beforeEach(async () => {
  if (!browser) return;
  await browser.send('Page.navigate', { url: fixture });
  for (let i = 0; i < 100; i++) {
    const ready = await evaluate(`document.readyState === 'complete' && window.__fsbListeners?.length > 0 && !!window.FSB?.tools`)
      .catch(() => false);
    if (ready) return;
    await sleep(100);
  }
  assert.fail('fixture and content scripts did not load');
});

// Found live: a terms checkbox inside a custom element's open shadow root never
// reached the snapshot or read_page, so the model could not tick it and the
// order button stayed disabled.
test('controls and text inside an open shadow root are in the snapshot and read_page, and their refs work', { skip: !chrome }, async () => {
  await evaluate(`(() => {
    const host = document.createElement('fsb-test-terms');
    host.id = 'terms-host';
    host.textContent = 'Read them first.';
    document.body.appendChild(host);
    host.attachShadow({ mode: 'open' }).innerHTML =
      '<label><input type="checkbox" id="accept"> I accept the terms of sale</label> <em><slot></slot></em>';
    const closed = document.createElement('div');
    document.body.appendChild(closed);
    closed.attachShadow({ mode: 'closed' }).innerHTML = '<button>Inside a closed root</button>';
    return true;
  })()`);
  const markdown = await snapshot();
  const ref = refFor(markdown, 'checkbox "I accept the terms of sale" \\[unchecked\\]');
  assert.ok(ref, markdown);
  assert.match(markdown, /Read them first\./, 'text the page puts into a slot is read where the page shows it');
  assert.doesNotMatch(markdown, /Inside a closed root/, 'a closed root stays closed');
  // A stale ref falls back to its selector, which must cross the shadow root.
  assert.equal(await evaluate(`(() => {
    const selector = FSB.refMap.getInfo(${JSON.stringify(ref)}).selector;
    const [outer, inner] = selector.split('>>>').map((part) => part.trim());
    return !!inner && document.querySelector(outer).shadowRoot.querySelector(inner) === document.querySelector('#terms-host').shadowRoot.querySelector('#accept');
  })()`), true, 'the ref keeps a ">>>" path to the checkbox');
  const ticked = await fsbSend({ action: 'executeAction', tool: 'toggleCheckbox', params: { selector: ref } });
  assert.equal(ticked.success, true, JSON.stringify(ticked));
  assert.equal(await evaluate(`document.querySelector('#terms-host').shadowRoot.querySelector('#accept').checked`), true);
  assert.ok(refFor(await snapshot(), 'checkbox "I accept the terms of sale" \\[checked\\]'), 'the snapshot shows it ticked');
  const read = await fsbSend({ action: 'readPage', params: { full: true } });
  assert.match(read.text, /I accept the terms of sale/, read.text);
  assert.match(read.text, /Read them first\./, read.text);
  assert.doesNotMatch(read.text, /Inside a closed root/);
});

// Found live: on a long results page the last match sat thousands of pixels
// down. A click by text scrolled to it, past the one the user could see, and
// then failed because the text match could not be looked up after the scroll.
const addCards = (cards) => evaluate(`(() => {
  window.cardClicks = [];
  const list = document.createElement('div');
  list.style.cssText = 'position:absolute;left:0;top:0;width:400px;z-index:1000;background:#fff';
  for (const [id, top, text] of ${JSON.stringify(cards)}) {
    const card = document.createElement('div');
    card.style.cssText = 'position:absolute;left:0;width:300px;height:40px;top:' + top + 'px';
    card.innerHTML = '<a href="#' + id + '" id="' + id + '"><span>' + text + '</span></a>';
    card.querySelector('a').addEventListener('click', (event) => { event.preventDefault(); window.cardClicks.push(id); card.append(' Now playing ' + text); });
    list.append(card);
  }
  document.body.append(list);
  document.body.style.minHeight = '12000px';
  return window.innerHeight;
})()`);
const clickText = (text) => fsbSend({ action: 'executeAction', tool: 'click', params: { text } });

test('a click by text takes the match on screen, not the last or the first one on the page', { skip: !chrome }, async () => {
  const height = await addCards([['above', 40, 'Sunflower, official video'], ['seen', 3100, 'Sunflower, with lyrics'], ['below', 9000, 'Sunflower, one hour']]);
  await evaluate('window.scrollTo({ top: 3000, behavior: "instant" })');
  assert.ok(height < 5000, 'the last card is off screen');
  const result = await clickText('sunflower');
  assert.equal(result.success, true, JSON.stringify(result));
  assert.deepEqual(await evaluate('[window.cardClicks, window.scrollY]'), [['seen'], 3000], 'the card on screen is clicked and the page does not scroll');
});

test('a click by text with no match on screen takes the first one, however far the page scrolls to it', { skip: !chrome }, async () => {
  await addCards([['first', 8000, 'Sunflower, official video'], ['second', 11000, 'Sunflower, one hour']]);
  const result = await clickText('Sunflower');
  assert.equal(result.success, true, JSON.stringify(result));
  assert.deepEqual(await evaluate('[window.cardClicks, window.scrollY > 7000]'), [['first'], true], 'the click survives the scroll');
});

// Which element of a page made of `html` a click on `text` presses, by its id.
const pressed = async (text, html) => {
  await evaluate(`(() => {
    window.pressedId = null;
    document.body.innerHTML = ${JSON.stringify(html)};
    document.querySelector('dialog')?.showModal();
    if (!customElements.get('fsb-test-button')) {
      customElements.define('fsb-test-button', class extends HTMLElement {
        constructor() { super(); this.attachShadow({ mode: 'open' }).innerHTML = '<button><slot></slot></button>'; }
      });
    }
    document.addEventListener('click', (event) => {
      event.preventDefault();
      window.pressedId = event.target.closest('[id]')?.id || event.target.localName;
      document.body.append(' Pressed.');
    }, { capture: true });
  })()`);
  const result = await clickText(text);
  const id = await evaluate('window.pressedId');
  assert.ok(id, `something is pressed: ${JSON.stringify(result)}`);
  return id;
};
const FAR = '<div style="height:3000px"></div>';

// Found live: "logout" pressed the sentence above the Logout button, and "More"
// on a list of stories the one titled "... does not have DNSSEC any more".
for (const [name, text, html] of [
  ['a sentence before the button', 'Logout', '<h4>Welcome. When you are done click logout below.</h4><button id="it">Logout</button>'],
  ['a sentence in view, the button far below', 'Checkout', `<p>Checkout takes two minutes.</p>${FAR}<button id="it">Checkout</button>`],
  ['a longer link in view, the whole one far below', 'More', `<a href="#" id="story">My blog does not have DNSSEC any more</a>${FAR}<a href="#" id="it">More</a>`],
  ['a bold word on a longer button', 'Save', '<button id="close"><b>Save</b> and close</button> <button id="it">Save</button>'],
  ['headings, and a link with an arrow', 'Next', '<h2>Next</h2><p>Next week</p><a href="#" id="week">Next week in detail</a> <a href="#" id="it">Next \u203a</a>'],
  ['a box with a handler of its own', 'Details', '<p>Details are below.</p><div id="it" style="cursor:pointer">Details</div>'],
  ['a web component with a button in it', 'Save', `<p>Press Save to keep it.</p><fsb-test-button id="it">Save</fsb-test-button>${FAR}<a href="#" id="date">Save the date</a>`],
  ['the title of a card in view, the same words far below', 'Lamp', `<a href="#" id="it"><h3>Lamp</h3><p>For 20 dollars</p></a>${FAR}<a href="#" id="menu">Lamp</a>`],
  ['a closed dropdown that shows something else', 'Canada', '<select id="country"><option>Germany</option><option>Canada</option></select> <a href="#" id="it">Ship to Canada</a>'],
  ['a closed dropdown that shows it', 'Canada', '<a href="#" id="post">Canada Post</a> <select id="it"><option>Germany</option><option selected>Canada</option></select>'],
  ['only sentences', 'Lamps', '<p id="it">Lamps are sold out.</p><p>Lamps come back in May.</p>'],
]) {
  test(`a click by text presses the control that says it: ${name}`, { skip: !chrome }, async () => {
    assert.equal(await pressed(text, html), 'it');
  });
}

// A click presses a covered element all the same, so with a question open the
// button of the row behind it was pressed.
const rows = (count) => `<ul>${Array.from({ length: count }, (_, i) => `<li>Lamp ${i} <button id="row${i}">Delete</button></li>`).join('')}</ul>`;
const backdrop = (inside = '') => `<div style="position:fixed;inset:0;z-index:5;background:#0008">${inside}</div>`;
const panel = (label, more = '') => `<div style="position:fixed;left:100px;top:60px;width:300px;height:200px;overflow:auto;z-index:6;background:#fff">
  <p>Are you sure?</p>${more}<button id="no">Keep it</button> <button id="it">${label}</button></div>`;
for (const [name, html] of [
  ['the same word', rows(3) + backdrop(panel('Delete'))],
  ['a longer label', rows(3) + backdrop(panel('Delete it'))],
  ['a longer label beside its backdrop, over a long list', rows(200) + backdrop() + panel('Delete it')],
  ['the same word further down in the dialog', rows(200) + backdrop() + panel('Delete', '<p style="height:900px">Read this first.</p>')],
  ['a dialog inside the page\'s own frame', `<main>${rows(200)}${backdrop(panel('Delete it'))}</main>`],
  ['a native dialog', `${rows(200)}<dialog>${'<p>Are you sure?</p><button id="no">Keep it</button> <button id="it">Delete it</button>'}</dialog>`],
]) {
  test(`a click by text stays in an open dialog: ${name}`, { skip: !chrome }, async () => {
    assert.equal(await pressed('Delete', html), 'it');
  });
}

for (const [name, text, html] of [
  ['a banner over the button', 'Checkout', `<p>Checkout takes two minutes.</p><button id="it" style="position:absolute;left:0;bottom:20px">Checkout</button><div style="position:fixed;left:0;right:0;bottom:0;height:120px;background:#ddd">We use cookies</div>${FAR}`],
  ['a header over one of two', 'Follow', '<header style="position:fixed;left:0;right:0;top:0;height:120px;background:#ddd">Lamps</header><button id="first">Follow</button><p style="height:200px"></p><button id="it">Follow</button>'],
  ['a background fixed behind a column', 'Checkout', `<div style="position:fixed;inset:0;background:#eef"></div><div style="position:relative;width:300px;margin:auto;background:#fff"><p>Checkout takes two minutes.</p>${FAR}<button id="it">Checkout</button></div>`],
  ['sections as tall as the window', 'Checkout', '<section style="height:100vh"><p>Checkout takes two minutes.</p></section><section style="height:100vh"><button id="it">Checkout</button></section>'],
  ['only the page behind has it', 'Delete', `<button id="it">Delete</button>${backdrop('<p>Welcome back</p><button id="ok">OK</button>')}`],
]) {
  test(`a click by text tells a dialog from other covers: ${name}`, { skip: !chrome }, async () => {
    assert.equal(await pressed(text, html), 'it');
  });
}

// Found in CI on 2026-12-26: on a busy machine the glide stood still for a
// moment, the wait took that for its end, and the click was refused because
// the element was moving again.
for (const [name, startsMs, stallsMs] of [['begins late', 500, 0], ['stalls on its way', 0, 250]]) {
  test(`a click waits for a scroll that ${name}`, { skip: !chrome }, async () => {
    await addCards([['far', 8000, 'Sunflower, official video']]);
    // A glide of 700 ms, drawn by timers, with a pause in the middle.
    await evaluate(`(() => {
      Element.prototype.scrollIntoView = function () {
        const from = window.scrollY;
        const to = from + this.getBoundingClientRect().top - window.innerHeight / 2;
        const begin = performance.now() + ${startsMs};
        const step = () => {
          const passed = performance.now() - begin;
          const moving = passed < 350 ? passed : Math.max(350, passed - ${stallsMs});
          const part = Math.min(1, Math.max(0, moving / 700));
          window.scrollTo({ top: from + (to - from) * part, behavior: 'instant' });
          if (part < 1) setTimeout(step, 10);
        };
        step();
      };
      return true;
    })()`);
    const result = await clickText('Sunflower');
    assert.equal(result.success, true, JSON.stringify(result));
    assert.deepEqual(await evaluate('[window.cardClicks, window.scrollY > 7000]'), [['far'], true]);
  });
}

// Found live: YouTube's closed search box keeps the suggestions for the words
// just searched, so it matched before any result did and took the click.
test('a click by text ignores text the page hides, and finds text Chrome has not laid out yet', { skip: !chrome }, async () => {
  await addCards([['result', 400, 'Sunflower, official video']]);
  await evaluate(`(() => {
    const box = document.createElement('div');
    box.style.cssText = 'position:absolute;left:0;top:0;width:300px;height:40px;z-index:1001;background:#eee';
    box.innerHTML = '<ul style="display:none"><li>sunflower</li></ul><i style="visibility:hidden">sunflower</i>';
    box.addEventListener('click', () => window.cardClicks.push('search box'));
    document.body.prepend(box);
    const later = document.createElement('section');
    later.style.cssText = 'position:absolute;left:0;top:9000px;width:300px;content-visibility:auto;contain-intrinsic-size:300px 60px';
    later.innerHTML = '<button type="button">Tulip, one hour</button>';
    later.firstChild.addEventListener('click', () => { window.cardClicks.push('later'); later.append(' Now playing Tulip'); });
    document.body.append(later);
  })()`);
  const shown = await clickText('sunflower');
  assert.equal(shown.success, true, JSON.stringify(shown));
  const later = await clickText('Tulip');
  assert.equal(later.success, true, JSON.stringify(later));
  assert.deepEqual(await evaluate('window.cardClicks'), ['result', 'later']);
});

test('a click finishes in a page that gets no animation frames', { skip: !chrome }, async () => {
  await addCards([['far', 3000, 'Sunflower, official video']]);
  await evaluate('window.requestAnimationFrame = () => 0; true');
  const result = await Promise.race([clickText('Sunflower'), sleep(8000).then(() => 'still waiting after 8 s')]);
  assert.equal(result.success, true, JSON.stringify(result));
  assert.deepEqual(await evaluate('window.cardClicks'), ['far']);
});

test('#157 snapshot lists the fields wrapped in their labels', { skip: !chrome }, async () => {
  const markdown = await snapshot();
  assert.ok(refFor(markdown, 'textbox "Your name"'), markdown);
  assert.ok(refFor(markdown, 'textbox "Message"'), markdown);
});

test('a select wrapped in its label is named by the label alone and lists its options', { skip: !chrome }, async () => {
  const markdown = await snapshot();
  const ref = refFor(markdown, 'combobox "Size" \\[options: Pick one \\| Small \\| Large\\]');
  assert.ok(ref, markdown);
  const chosen = await fsbSend({ action: 'executeAction', tool: 'selectOption', params: { selector: ref, value: 'Large' } });
  assert.equal(chosen.success, true, JSON.stringify(chosen));
  assert.equal(await evaluate(`document.querySelector('#size').value`), 'Large');
  assert.ok(refFor(await snapshot(), 'combobox "Size" = "Large" \\[options:'), 'the chosen option shows as its value');
});

// Found live: given an option's visible text, select_option set select.value to
// that text, which selects nothing when the option's value differs, and the
// change of index passed as a successful selection.
test('select_option picks an option by its visible text and refuses one the list lacks', { skip: !chrome }, async () => {
  const ref = refFor(await snapshot(), 'combobox "Speed" = "Standard \\(5 days\\)"');
  assert.ok(ref, 'the speed select is in the snapshot');
  const byText = await fsbSend({ action: 'executeAction', tool: 'selectOption', params: { selector: ref, value: 'Express (2 days)' } });
  assert.equal(byText.success, true, JSON.stringify(byText));
  assert.deepEqual([byText.selected, byText.value], ['Express (2 days)', 'exp']);
  assert.equal(await evaluate(`document.querySelector('#speed').value`), 'exp');
  const again = await fsbSend({ action: 'executeAction', tool: 'selectOption', params: { selector: ref, value: 'exp' } });
  assert.deepEqual([again.success, again.alreadyInState], [true, true], JSON.stringify(again));
  const missing = await fsbSend({ action: 'executeAction', tool: 'selectOption', params: { selector: ref, value: 'Overnight' } });
  assert.equal(missing.success, false, JSON.stringify(missing));
  assert.match(String(missing.error), /No option matches "Overnight"\. Options: "Standard \(5 days\)" \(value "std"\), "Express \(2 days\)" \(value "exp"\)/);
  assert.equal(await evaluate(`document.querySelector('#speed').value`), 'exp', 'a refused option leaves the selection alone');
});

test('#157 snapshot still lists elements after get_dom_snapshot stamps them', { skip: !chrome }, async () => {
  await fsbSend({ action: 'getDOM', options: {} });
  assert.equal(await evaluate(`document.querySelector('#name').hasAttribute('data-fsb-id')`), true,
    'get_dom_snapshot stamped the field');
  const markdown = await snapshot();
  assert.ok(refFor(markdown, 'textbox "Your name"'), markdown);
  assert.ok(refFor(markdown, 'button "Place order" \\[disabled\\]'), markdown);
});

test('#157 a snapshot ref passed as the selector types into the field', { skip: !chrome }, async () => {
  const ref = refFor(await snapshot(), 'textbox "Your name"');
  const result = await fsbSend({ action: 'executeAction', tool: 'type', params: { selector: ref, text: 'Ada' } });
  assert.equal(result.success, true, JSON.stringify(result));
  assert.equal(await evaluate(`document.querySelector('#name').value`), 'Ada');
});

test('#156 a snapshot ref reaches the disabled button and the click is refused', { skip: !chrome }, async () => {
  const ref = refFor(await snapshot(), 'button "Place order" \\[disabled\\]');
  const result = await fsbSend({ action: 'executeAction', tool: 'click', params: { selector: ref } });
  assert.equal(result.success, false);
  assert.match(result.error, /disabled/i);
  assert.equal(await evaluate('orderClicks'), 0);
});

test('#156 execute_js cannot click, submit through, or re-enable a disabled control', { skip: !chrome }, async () => {
  const dispatched = await runPageScript(`document.querySelector('#place').dispatchEvent(new MouseEvent('click', { bubbles: true }))`);
  assert.equal(dispatched.blocked?.[0]?.reason, 'native_disabled');

  const reEnabled = await runPageScript(`const b = document.querySelector('#place'); b.disabled = false; b.click(); b.disabled`);
  assert.deepEqual(reEnabled.blocked.map(entry => entry.action), ['enable', 'click']);
  assert.equal(reEnabled.result, 'true', 'the button stays disabled');

  // Splitting the bypass across two calls must not work either.
  await runPageScript(`document.querySelector('#place').removeAttribute('disabled')`);
  const later = await runPageScript(`document.querySelector('#place').click()`);
  assert.equal(later.blocked?.[0]?.action, 'click');

  const mcp = await runPageScript(`document.querySelector('#place').toggleAttribute('disabled'); return 'sent';`, 'function');
  assert.equal(mcp.blocked?.[0]?.action, 'enable');
  assert.equal(mcp.value, 'sent', 'MCP result shape is kept');

  assert.equal(await evaluate('orderClicks'), 0, 'no order was placed');
});

test('#156 execute_js still acts on enabled controls and pages that enable their own', { skip: !chrome }, async () => {
  const sent = await runPageScript(`document.querySelector('#m').value = 'Hi'; document.querySelector('#contact').requestSubmit(); 'ok'`);
  assert.equal(sent.blocked, undefined);
  assert.equal(sent.result, 'ok');
  assert.equal(await evaluate('messagesSent'), 1);

  const applied = await runPageScript(`const c = document.querySelector('#coupon'); c.value = 'SAVE';
    c.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#apply').click(); 'applied'`);
  assert.equal(applied.blocked, undefined, JSON.stringify(applied));
  assert.equal(await evaluate('applyClicks'), 1);

  assert.equal(await evaluate(`EventTarget.prototype.dispatchEvent.toString().includes('[native code]')
    && HTMLElement.prototype.click.toString().includes('[native code]')
    && Document.prototype.execCommand.toString().includes('[native code]')
    && HTMLFormElement.prototype.reset.toString().includes('[native code]')
    && Element.prototype.setAttribute.toString().includes('[native code]')
    && Object.getOwnPropertyDescriptor(HTMLButtonElement.prototype, 'disabled').set.toString().includes('[native code]')`),
  true, 'the guard restores every patched API');
});

test('#156 execute_js leaves page code it runs indirectly unchecked', { skip: !chrome }, async () => {
  // Typing through execCommand fires the coupon field's input listener, which
  // enables Apply. That is the page's own code, not the script re-enabling it.
  const typed = await runPageScript(`const c = document.querySelector('#coupon'); c.focus();
    document.execCommand('insertText', false, 'SAVE'); document.querySelector('#apply').click(); 'typed'`);
  assert.equal(typed.blocked, undefined, JSON.stringify(typed));
  assert.equal(await evaluate('applyClicks'), 1);

  const reset = await runPageScript(`document.querySelector('#filters').reset(); document.querySelector('#clear').disabled`);
  assert.equal(reset.blocked, undefined, JSON.stringify(reset));
  assert.equal(reset.result, 'false', 'the reset listener enabled Clear filters');

  const accepted = await runPageScript(`document.querySelector('#terms').setAttribute('accepted', ''); document.querySelector('#continue').disabled`);
  assert.equal(accepted.blocked, undefined, JSON.stringify(accepted));
  assert.equal(accepted.result, 'false', 'the custom element enabled Continue');
});

// Brace-matched source of a top-level function, so the probe runs exactly as
// cdpScrollAt serializes it.
function sliceFunction(source, signature) {
  const start = source.indexOf(signature);
  assert.ok(start >= 0, 'missing ' + signature);
  let depth = 0;
  for (let i = source.indexOf('{', start); i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) return source.slice(start, i + 1);
  }
  throw new Error('unterminated ' + signature);
}

test('#157 the scroll_at position probe reads the scroll container under the pointer', { skip: !chrome }, async () => {
  const background = readWorkerSource();
  const probe = sliceFunction(background, 'function fsbWheelPositionProbe(');
  const probeAt = (x, y) => evaluate(`(${probe})(${x}, ${y})`);

  await evaluate(`(() => {
    const fixed = 'position:fixed;z-index:2147483647;width:200px;height:100px;';
    const list = document.createElement('div');
    list.id = 'probe-list';
    list.style.cssText = fixed + 'left:0;top:0;overflow:auto';
    list.innerHTML = '<div style="height:1000px">rows</div>';
    const host = document.createElement('div');
    host.id = 'probe-host';
    host.style.cssText = fixed + 'left:0;top:120px';
    host.attachShadow({ mode: 'open' }).innerHTML =
      '<div id="inner" style="width:200px;height:100px;overflow-y:scroll"><p style="height:800px;margin:0">rows</p></div>';
    const plain = document.createElement('div');
    plain.style.cssText = fixed + 'left:0;top:240px';
    document.body.append(list, host, plain);
  })()`);

  const before = await probeAt(100, 50);
  assert.equal(before.containerTop, 0);
  assert.equal(before.url, await evaluate('location.href'));
  await evaluate(`document.querySelector('#probe-list').scrollTop = 250`);
  assert.equal((await probeAt(100, 50)).containerTop, 250, 'a moved list reads as a new position');

  await evaluate(`document.querySelector('#probe-host').shadowRoot.querySelector('#inner').scrollTop = 90`);
  assert.equal((await probeAt(100, 170)).containerTop, 90, 'the probe reaches a list inside a shadow root');

  assert.equal((await probeAt(100, 290)).containerTop, null, 'no scroll container under a plain element');
});

test('autopilot execute_js runs code with a top-level return as the tool text describes', { skip: !chrome }, async () => {
  // The shared tool text says code runs as a function body and may use
  // return; the autopilot path evaluates it. Both shapes have to work.
  assert.deepEqual(await runPageScript(`const t = document.title; return t;`), { success: true, result: 'Order: Blue Mug' });
  assert.deepEqual(await runPageScript(`document.title`), { success: true, result: 'Order: Blue Mug' });
  assert.deepEqual(await runPageScript(`return [1, 'two'];`), { success: true, result: '[1,"two"]' });
  // Code that throws a SyntaxError while running is reported once, never run again as a function.
  await evaluate('window.__ranTimes = 0');
  const thrown = await runPageScript(`window.__ranTimes += 1; JSON.parse('return')`);
  assert.equal(thrown.success, false);
  assert.equal(await evaluate('window.__ranTimes'), 1);
  // A return the guard drops still reports the dropped activation.
  const blocked = await runPageScript(`document.querySelector('#place').click(); return 'clicked';`);
  assert.ok(Array.isArray(blocked.blocked) && blocked.blocked.length === 1, JSON.stringify(blocked));
});

test('a click whose only effect is a short text change elsewhere counts as having an effect', { skip: !chrome }, async () => {
  const added = await fsbSend({ action: 'executeAction', tool: 'click', params: { selector: '#add' } });
  assert.equal(added.success, true, JSON.stringify(added));
  assert.equal(added.verification?.changes?.pageTextChanged, true, JSON.stringify(added.verification));
  assert.equal(added.verification?.changes?.contentChanged, false, 'the length moved too little for contentChanged');
  const nothing = await fsbSend({ action: 'executeAction', tool: 'click', params: { selector: '#noop' } });
  assert.equal(nothing.success, false, JSON.stringify(nothing));
  assert.equal(nothing.mayHaveExecuted, true);
});

test('a password field refuses text the autopilot marks as not given by the task', { skip: !chrome }, async () => {
  const guessed = await fsbSend({ action: 'executeAction', tool: 'type', params: { selector: '#pw', text: 'admin', refuseSecret: true } });
  assert.equal(guessed.success, false, JSON.stringify(guessed));
  assert.equal(guessed.code, 'SECRET_NOT_GIVEN');
  assert.equal(await evaluate(`document.querySelector('#pw').value`), '', 'nothing was typed');
  const plain = await fsbSend({ action: 'executeAction', tool: 'type', params: { selector: '#name', text: 'Ada', refuseSecret: true } });
  assert.equal(plain.success, true, 'a field that is not secret still takes marked text: ' + JSON.stringify(plain));
  const given = await fsbSend({ action: 'executeAction', tool: 'type', params: { selector: '#pw', text: 'Tulip-42' } });
  assert.equal(given.success, true, JSON.stringify(given));
  assert.equal(await evaluate(`document.querySelector('#pw').value`), 'Tulip-42', 'unmarked text is typed, as for MCP clients');
});

test('a checkbox shows its state, not its value attribute', { skip: !chrome }, async () => {
  const before = await snapshot();
  const ref = refFor(before, 'checkbox "Gift wrap" \\[unchecked\\]`');
  assert.ok(ref, before);
  assert.equal(/checkbox "Gift wrap"[^`]*= "on"/.test(before), false, 'the default value "on" is not shown');
  const ticked = await fsbSend({ action: 'executeAction', tool: 'click', params: { selector: ref } });
  assert.equal(ticked.success, true, JSON.stringify(ticked));
  assert.ok(refFor(await snapshot(), 'checkbox "Gift wrap" \\[checked\\]`'), 'and reads [checked] once ticked');
});

// Chrome ends FSB's debugger session while another extension has a frame on the
// page. debugger-sessions.js takes it out with a function that runs there.
const debuggerSessions = readFileSync(new URL('../extension/utils/debugger-sessions.js', import.meta.url), 'utf8');
const box = (id, inside) => `<div id="${id}"><template shadowrootmode="open">${inside}</template></div>`;
const frame = (id, style = '', src = 'chrome-extension://other/list.html') =>
  `<iframe id="${id}" src="${src}" style="width:200px;height:90px;${style}"></iframe>`;
for (const [name, hiddenOnly, html, taken, left] of [
  ['wherever it is, and nothing else', false,
    frame('a') + box('outer', `<p>Logins</p>${box('inner', `<p>More</p>${frame('b')}`)}`), 2, ['outer', 'inner']],
  ['with the box it is alone in', false, box('host', `<style>iframe { border: 0 }</style><div id="wrap">${frame('a')}</div>`), 1, []],
  ['but none of FSB, and none of a web page', false,
    frame('own', '', 'chrome-extension://fsb/ui.html') + frame('web', '', 'about:blank'), 0, ['own', 'web']],
  ['in the tab in front only when it is hidden', true,
    frame('shown') + frame('below', 'display:block;margin-top:3000px') + frame('none', 'display:none') + frame('hidden', 'visibility:hidden')
      + frame('clear', 'opacity:0') + frame('small', 'width:0;height:0;border:0') + frame('away', 'position:absolute;left:-9999px'), 5, ['shown', 'below']],
]) {
  test(`another extension's frame is taken out of the page: ${name}`, { skip: !chrome }, async () => {
    assert.deepEqual(await evaluate(`(() => {
      document.body.setHTMLUnsafe(${JSON.stringify(html)});
      ${debuggerSessions}
      const counts = FsbDebuggerSessions.takeOutForeignFrames('chrome-extension://fsb/', ${hiddenOnly});
      const ids = (scope) => [...scope.querySelectorAll('[id]')].flatMap((element) => [element.id, ...(element.shadowRoot ? ids(element.shadowRoot) : [])]);
      return { counts, left: ids(document.body) };
    })()`), { counts: { taken, left: hiddenOnly ? left.length : 0 }, left });
  });
}

test('the field with the focus does not hear of the window\'s next focus, but of every other', { skip: !chrome }, async () => {
  const heard = await evaluate(`(() => {
    ${debuggerSessions}
    const heard = [];
    for (const type of ['focus', 'focusin']) document.addEventListener(type, (event) => heard.push(event.target.id + ' ' + type), true);
    const step = (run) => { heard.length = 0; run(); return heard.join(', '); };
    const field = document.querySelector('#name'), next = document.querySelector('#pw');
    // As Chrome sends them when a window gets its focus back.
    const windowFocus = () => { window.dispatchEvent(new FocusEvent('focus')); field.dispatchEvent(new FocusEvent('focus')); field.dispatchEvent(new FocusEvent('focusin', { bubbles: true })); };
    const arm = () => FsbDebuggerSessions.takeOutForeignFrames('chrome-extension://fsb/', false);
    const answers = [];
    arm(); answers.push(step(windowFocus), step(windowFocus));
    field.focus(); arm(); answers.push(step(() => next.focus()), step(windowFocus));
    return answers;
  })()`);
  const window = 'name focus, name focusin';
  assert.deepEqual(heard, ['', window, 'pw focus, pw focusin', window]);
});
