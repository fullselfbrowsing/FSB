'use strict';

// Name binding: a selector "text=<visible name>" (and click's text parameter)
// as an element address.
//
// Loads the real content modules (utils.js, dom-state.js, selectors.js,
// accessibility.js, dom-analysis.js) and the executeAction target-resolution
// prelude from messaging.js into one vm context over a small stub DOM (the
// harness of tests/snapshot-ref-addressing.test.js, with text-node values,
// open shadow roots and URL added), then checks that:
//   - an exact unique name binds and the tool runs on that element's ref;
//   - words and the surrounding item bind ("Add to cart blue mug");
//   - an ambiguous name lists candidate refs that work, and runs nothing;
//   - a missing name runs nothing and lists the closest names;
//   - a control that can commit binds only by an exact name unique in the
//     whole document (hidden copies and open shadow roots counted);
//   - the role filter, the password / vault exclusions and ordinals hold;
//   - click's text parameter no longer picks the last match;
//   - the refusal text keeps its candidates through mapFSBError.
//
// Node 20 compatible; binds no port.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');

const repoRoot = path.resolve(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(repoRoot, relative), 'utf8');

// ---------------------------------------------------------------------------
// Stub DOM. Selectors support comma lists of compounds built from tag, #id,
// .class, [attr], [attr="v"], [attr*="v"] and :not(<compound>); anything else
// throws, so an unexpected query fails loudly (callers that probe optional
// syntax catch it).

const VOID_TAGS = new Set(['input', 'img', 'br', 'hr']);

function splitTopLevel(text, separator) {
  const parts = [];
  let depth = 0;
  let quote = null;
  let current = '';
  for (const ch of text) {
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '(' || ch === '[') {
      depth++;
    } else if (ch === ')' || ch === ']') {
      depth--;
    } else if (ch === separator && depth === 0) {
      parts.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  parts.push(current);
  return parts.map((part) => part.trim()).filter(Boolean);
}

function matchesCompound(node, compound) {
  let rest = compound.trim();
  if (!rest) throw new SyntaxError('empty selector');
  const tag = rest.match(/^[a-zA-Z][a-zA-Z0-9-]*/);
  if (tag) {
    if (node.tagName !== tag[0].toUpperCase()) return false;
    rest = rest.slice(tag[0].length);
  } else if (rest[0] === '*') {
    rest = rest.slice(1);
  }
  while (rest) {
    let m;
    if ((m = rest.match(/^#([\w-]+)/))) {
      if (node.getAttribute('id') !== m[1]) return false;
    } else if ((m = rest.match(/^\.([\w-]+)/))) {
      if (!(node.getAttribute('class') || '').split(/\s+/).includes(m[1])) return false;
    } else if ((m = rest.match(/^\[([\w-]+)(?:(\*?=)"([^"]*)")?\]/))) {
      const value = node.getAttribute(m[1]);
      if (value === null) return false;
      if (m[2] === '=' && value !== m[3]) return false;
      if (m[2] === '*=' && !value.includes(m[3])) return false;
    } else if ((m = rest.match(/^:not\((.+?)\)(?=$|[#.[:])/))) {
      if (matchesCompound(node, m[1])) return false;
    } else {
      throw new SyntaxError(`unsupported selector: ${compound}`);
    }
    rest = rest.slice(m[0].length);
  }
  return true;
}

function matchesList(node, selector) {
  if (!node || node.nodeType !== 1) return false;
  return splitTopLevel(selector, ',').some((compound) => {
    if (/\s/.test(compound.replace(/"[^"]*"/g, ''))) throw new SyntaxError(`no combinators: ${compound}`);
    return matchesCompound(node, compound);
  });
}

function makeText(value) {
  return {
    nodeType: 3,
    parentNode: null,
    parentElement: null,
    childNodes: [],
    nodeValue: String(value),
    textContent: String(value),
  };
}

function descendants(root) {
  const out = [];
  (function walk(node) {
    for (const child of node.childNodes) {
      if (child.nodeType === 1) {
        out.push(child);
        walk(child);
      }
    }
  })(root);
  return out;
}

function makeElement(tagName, attrs = {}, children = []) {
  const attributes = new Map();
  for (const [key, value] of Object.entries(attrs)) {
    if (value !== undefined && value !== null && value !== false) attributes.set(key.toLowerCase(), value === true ? '' : String(value));
  }
  let value = attributes.get('value') || '';
  const el = {
    nodeType: 1,
    tagName: tagName.toUpperCase(),
    nodeName: tagName.toUpperCase(),
    childNodes: [],
    parentNode: null,
    parentElement: null,
    shadowRoot: null,
    dataset: {},
    style: {},
    rect: { left: 10, top: 10, width: 120, height: 24 },
    clicks: 0,
    getAttribute(name) {
      const key = String(name).toLowerCase();
      return attributes.has(key) ? attributes.get(key) : null;
    },
    hasAttribute(name) { return attributes.has(String(name).toLowerCase()); },
    setAttribute(name, next) { attributes.set(String(name).toLowerCase(), String(next)); },
    removeAttribute(name) { attributes.delete(String(name).toLowerCase()); },
    getBoundingClientRect() {
      const r = el.rect;
      return { left: r.left, top: r.top, width: r.width, height: r.height, x: r.left, y: r.top, right: r.left + r.width, bottom: r.top + r.height };
    },
    appendChild(child) {
      if (child.parentNode) child.parentNode.childNodes.splice(child.parentNode.childNodes.indexOf(child), 1);
      child.parentNode = el;
      child.parentElement = el;
      el.childNodes.push(child);
      return child;
    },
    remove() {
      if (!el.parentNode) return;
      el.parentNode.childNodes.splice(el.parentNode.childNodes.indexOf(el), 1);
      el.parentNode = null;
      el.parentElement = null;
    },
    contains(other) {
      for (let node = other; node; node = node.parentNode) if (node === el) return true;
      return false;
    },
    matches(selector) { return matchesList(el, selector); },
    closest(selector) {
      for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
        if (matchesList(node, selector)) return node;
      }
      return null;
    },
    querySelectorAll(selector) { return descendants(el).filter((node) => matchesList(node, selector)); },
    querySelector(selector) { return el.querySelectorAll(selector)[0] || null; },
    getRootNode() {
      let node = el;
      while (node.parentNode) node = node.parentNode;
      return node;
    },
    focus() { if (el.ownerDocument) el.ownerDocument.activeElement = el; },
    click() { el.clicks++; },
    get isConnected() {
      const root = el.getRootNode();
      return !!el.ownerDocument && (root === el.ownerDocument || (root.host ? root.host.isConnected : false));
    },
    get id() { return el.getAttribute('id') || ''; },
    get name() { return el.getAttribute('name') || ''; },
    get className() { return el.getAttribute('class') || ''; },
    get placeholder() { return el.getAttribute('placeholder') || ''; },
    get href() { return el.getAttribute('href') || ''; },
    get type() {
      if (el.tagName === 'INPUT') return (el.getAttribute('type') || 'text').toLowerCase();
      if (el.tagName === 'BUTTON') return (el.getAttribute('type') || 'submit').toLowerCase();
      return el.getAttribute('type') || '';
    },
    get value() { return value; },
    set value(next) { value = String(next); },
    get disabled() { return el.hasAttribute('disabled'); },
    get required() { return el.hasAttribute('required'); },
    get checked() { return el.hasAttribute('checked'); },
    get form() { return el.parentElement ? el.parentElement.closest('form') : null; },
    get isContentEditable() { return el.getAttribute('contenteditable') === 'true'; },
    get children() { return el.childNodes.filter((node) => node.nodeType === 1); },
    get firstElementChild() { return el.children[0] || null; },
    get previousElementSibling() {
      if (!el.parentNode) return null;
      const siblings = el.parentNode.childNodes.filter((node) => node.nodeType === 1);
      return siblings[siblings.indexOf(el) - 1] || null;
    },
    get textContent() { return el.childNodes.map((node) => node.textContent).join(''); },
    get innerText() { return el.textContent; },
  };
  for (const child of children) el.appendChild(typeof child === 'string' ? makeText(child) : child);
  if (VOID_TAGS.has(tagName.toLowerCase())) el.childNodes.length = 0;
  return el;
}

// An open shadow root: its children have no parentElement, like the real one.
function attachShadow(host, children) {
  const root = {
    nodeType: 11,
    host,
    mode: 'open',
    childNodes: [],
    parentNode: null,
    get children() { return root.childNodes.filter((node) => node.nodeType === 1); },
  };
  for (const child of children) {
    child.parentNode = root;
    child.parentElement = null;
    root.childNodes.push(child);
  }
  host.shadowRoot = root;
  return root;
}

function makeDocument() {
  const doc = {
    nodeType: 9,
    activeElement: null,
    title: 'Name binding fixture',
    documentElement: { scrollHeight: 800, scrollTop: 0, clientHeight: 800 },
    queries: [],
    querySelectorAll(selector) {
      doc.queries.push(selector);
      return descendants(doc.body).filter((node) => matchesList(node, selector));
    },
    querySelector(selector) {
      doc.queries.push(selector);
      return descendants(doc.body).find((node) => matchesList(node, selector)) || null;
    },
    getElementById(id) { return descendants(doc.body).find((node) => node.id === id) || null; },
  };
  const body = makeElement('body');
  body.parentNode = doc;
  doc.body = body;
  doc.childNodes = [body];
  return doc;
}

function adopt(doc, node) {
  node.ownerDocument = doc;
  for (const child of node.childNodes) if (child.nodeType === 1) adopt(doc, child);
  if (node.shadowRoot) for (const child of node.shadowRoot.childNodes) if (child.nodeType === 1) adopt(doc, child);
  return node;
}

// ---------------------------------------------------------------------------
// One content-script context per test.

const noop = () => {};
const SOURCES = {
  utils: read('extension/content/utils.js'),
  domState: read('extension/content/dom-state.js'),
  selectors: read('extension/content/selectors.js'),
  accessibility: read('extension/content/accessibility.js'),
  domAnalysis: read('extension/content/dom-analysis.js'),
  messaging: read('extension/content/messaging.js'),
  actions: read('extension/content/actions.js'),
};

const EXECUTE_CASE = "case 'executeAction':";
function executeActionPrelude() {
  const start = SOURCES.messaging.indexOf(EXECUTE_CASE);
  assert.ok(start > 0, 'executeAction case present');
  const body = start + EXECUTE_CASE.length;
  const stop = SOURCES.messaging.indexOf('if (FSB.tools[tool]) {', body);
  assert.ok(stop > body, 'tool handler guard present');
  return SOURCES.messaging.slice(body, stop);
}

function loadContentScripts() {
  const doc = makeDocument();
  const warnings = [];
  const logger = {
    log: noop, info: noop, error: noop, debug: noop,
    warn: (message, data) => warnings.push({ message, data }),
    logDOMOperation: noop, logTiming: noop, logComm: noop, logActionExecution: noop,
  };
  const FSB = { _modules: {}, logger, sessionId: 'test-session' };
  const win = {
    __FSB_SKIP_INIT__: false,
    FSB,
    innerWidth: 1280,
    innerHeight: 800,
    scrollX: 0,
    scrollY: 0,
    location: { href: 'https://shop.example.test/catalog', hostname: 'shop.example.test', pathname: '/catalog' },
  };
  win.top = win;
  const sandbox = {
    crypto: require('node:crypto').webcrypto,
    window: win,
    document: doc,
    console,
    URL,
    Node: { ELEMENT_NODE: 1, TEXT_NODE: 3 },
    WeakRef,
    getComputedStyle: (el) => ({
      display: el.style.display || 'block',
      visibility: el.style.visibility || 'visible',
      opacity: el.style.opacity || '1',
      cursor: el.style.cursor || 'auto',
    }),
  };
  win.getComputedStyle = sandbox.getComputedStyle;
  vm.createContext(sandbox);
  for (const [name, source] of [
    ['utils.js', SOURCES.utils],
    ['dom-state.js', SOURCES.domState],
    ['selectors.js', SOURCES.selectors],
    ['accessibility.js', SOURCES.accessibility],
    ['dom-analysis.js', SOURCES.domAnalysis],
  ]) {
    vm.runInContext(source, sandbox, { filename: name });
  }
  FSB.generateSelectors = (el) => [{ selector: el.id ? `#${el.id}` : el.tagName.toLowerCase() }];
  FSB.viewportGlow = { show: noop, setState: noop };
  FSB.progressOverlay = { create: noop, update: noop, show: noop };

  const prelude = vm.runInContext(
    `(function (request, FSB, sendResponse, document, logger) {${executeActionPrelude()}\nreturn { continued: true, nameBinding };\n})`,
    sandbox,
    { filename: 'messaging.js#executeAction-prelude' }
  );

  const toolCalls = [];
  const lookup = (tool, params) => {
    toolCalls.push({ tool, selector: params.selector, text: params.text });
    return FSB.querySelectorWithShadow(params.selector);
  };
  FSB.tools = {
    click(params) {
      const target = lookup('click', params);
      if (!target) return { success: false, error: 'Element not found' };
      target.click();
      return { success: true, target };
    },
    type(params) {
      const target = lookup('type', params);
      if (!target) return { success: false, error: 'Element not found' };
      target.value = params.text;
      return { success: true, target };
    },
    toggleCheckbox(params) {
      const target = lookup('toggleCheckbox', params);
      return target ? { success: true, target } : { success: false, error: 'Element not found' };
    },
    getText(params) {
      const target = lookup('getText', params);
      return target ? { success: true, target, text: target.textContent } : { success: false, error: 'Element not found' };
    },
  };

  function execute(tool, params) {
    const responses = [];
    const request = { action: 'executeAction', tool, params, source: 'mcp-manual' };
    const outcome = prelude(request, FSB, (response) => responses.push(response), doc, logger);
    if (!outcome || outcome.continued !== true) return { refused: responses, params, result: null, bound: null };
    assert.equal(responses.length, 0, 'nothing answered before the tool');
    return { refused: null, params, result: FSB.tools[tool](params), bound: outcome.nameBinding };
  }

  const el = (tag, attrs, children) => makeElement(tag, attrs, children);
  const mount = (...nodes) => {
    for (const node of nodes) doc.body.appendChild(adopt(doc, node));
    return nodes;
  };
  return { FSB, doc, el, mount, execute, toolCalls, warnings };
}

// Three product cards, each a list item with a heading, a price, a title link
// and an "Add to cart" link (same-origin navigation links are not commit-class).
function buildCatalog(ctx) {
  const cards = {};
  const items = [];
  for (const [key, title] of [['blue', 'Blue mug'], ['red', 'Red mug'], ['green', 'Green mug']]) {
    const titleLink = ctx.el('a', { id: `${key}-title`, href: `/p/${key}` }, [title]);
    const add = ctx.el('a', { id: `${key}-add`, href: `/cart?add=${key}` }, ['Add to cart']);
    const item = ctx.el('li', { class: 'product-card' }, [
      ctx.el('h3', {}, [titleLink]),
      ctx.el('span', { class: 'price' }, ['$12']),
      add,
    ]);
    cards[key] = { titleLink, add, item };
    items.push(item);
  }
  const list = ctx.el('ul', { id: 'results' }, items);
  ctx.mount(list);
  return cards;
}

function refsIn(error) {
  return [...error.matchAll(/^(e\d+) /gm)].map((m) => m[1]);
}

// ---------------------------------------------------------------------------

test('an exact unique name binds and the tool runs on that element\'s ref', () => {
  const ctx = loadContentScripts();
  const pricing = ctx.el('a', { id: 'pricing', href: '/pricing' }, ['Pricing']);
  const docs = ctx.el('a', { id: 'docs', href: '/docs' }, ['Docs']);
  ctx.mount(ctx.el('nav', {}, [pricing, docs]));

  const outcome = ctx.execute('click', { selector: 'text=pricing' });
  assert.equal(outcome.refused, null);
  assert.match(outcome.params.selector, /^e\d+$/, 'the tool receives a ref');
  assert.equal(outcome.params.ref, outcome.params.selector);
  assert.equal(outcome.result.target, pricing);
  assert.equal(pricing.clicks, 1);
  assert.equal(docs.clicks, 0);
  assert.deepEqual({ ...outcome.bound }, { ref: outcome.params.selector, role: 'link', name: 'Pricing', by: 'exact' });
  assert.equal(ctx.FSB.resolveRef(outcome.bound.ref), pricing, 'the bound ref is registered');
  // The tool's result carries bound to the caller. The action call may sit in
  // a try/finally that tells the status pill the action has ended.
  assert.match(SOURCES.messaging,
    /result = await executeContentAction\(tool, params\);\n(?:\s*\} finally \{\n[^\n]*\n\s*\}\n)?[^\n]*\n(?:\s*\/\/[^\n]*\n)*\s*if \(nameBinding && result && typeof result === 'object'\) result = \{ \.\.\.result, bound: nameBinding \};/);

  // The prefix is case-insensitive and normalisation drops a trailing count.
  const cart = ctx.el('a', { id: 'cart', href: '/cart' }, ['Cart (2)']);
  ctx.mount(cart);
  const again = ctx.execute('click', { selector: '  TEXT= cart ' });
  assert.equal(again.result.target, cart);
  assert.equal(again.bound.by, 'exact');
});

test('a number written in the name picks the item that ends in it, and never binds a different one', () => {
  // Only the 1994 film is on the page: "(2019)" names something else.
  const ctx = loadContentScripts();
  const old = ctx.el('a', { id: 'lk94', href: '/title/1994' }, ['The Lion King (1994)']);
  ctx.mount(ctx.el('main', {}, [old]));
  const missing = ctx.execute('click', { selector: 'text=The Lion King (2019)' });
  assert.equal(missing.result, null);
  assert.equal(missing.refused[0].errorCode, 'BIND_NEEDS_CONFIRMATION');
  assert.match(missing.refused[0].error, /whose number differs from the one given/);
  const named = missing.refused[0].error.match(/retry with (e\d+) as the selector/);
  assert.ok(named, missing.refused[0].error);
  assert.equal(ctx.FSB.resolveRef(named[1]), old);
  assert.equal(old.clicks, 0);

  // With both on the page, the number picks one.
  const ctx2 = loadContentScripts();
  const a94 = ctx2.el('a', { id: 'lk94', href: '/title/1994' }, ['The Lion King (1994)']);
  const a19 = ctx2.el('a', { id: 'lk19', href: '/title/2019' }, ['The Lion King (2019)']);
  ctx2.mount(ctx2.el('main', {}, [a94, a19]));
  const picked = ctx2.execute('click', { selector: 'text=The Lion King (2019)' });
  assert.equal(picked.refused, null, picked.refused && picked.refused[0].error);
  assert.equal(picked.result.target, a19);
  assert.equal(picked.bound.by, 'exact');
  assert.equal(a94.clicks, 0);
  // Without a number, the two are still ambiguous.
  const either = ctx2.execute('click', { selector: 'text=The Lion King' });
  assert.equal(either.refused[0].errorCode, 'BIND_AMBIGUOUS');
});

test('words and the surrounding item bind: "Add to cart blue mug"', () => {
  const ctx = loadContentScripts();
  const cards = buildCatalog(ctx);
  const outcome = ctx.execute('click', { selector: 'text=Add to cart blue mug' });
  assert.equal(outcome.refused, null, outcome.refused && outcome.refused[0].error);
  assert.equal(outcome.result.target, cards.blue.add);
  assert.equal(outcome.bound.by, 'context');
  assert.equal(outcome.bound.name, 'Add to cart');
  assert.equal(cards.blue.titleLink.clicks + cards.red.add.clicks + cards.green.add.clicks, 0);

  // Every target word in the name or a label binds by match.
  const field = ctx.el('input', { id: 'email', type: 'email', 'aria-label': 'Email address' });
  ctx.mount(ctx.el('form', { id: 'signup' }, [field]));
  const typed = ctx.execute('type', { selector: 'text=email', text: 'a@b.test' });
  assert.equal(typed.refused, null, typed.refused && typed.refused[0].error);
  assert.equal(typed.result.target, field);
  assert.equal(field.value, 'a@b.test');
  assert.equal(typed.bound.by, 'match');
  assert.equal(typed.bound.role, 'textbox');
});

test('an ambiguous name lists candidate refs that work, and runs nothing', () => {
  const ctx = loadContentScripts();
  const cards = buildCatalog(ctx);
  const outcome = ctx.execute('click', { selector: 'text=Add to cart' });
  assert.equal(outcome.result, null, 'the tool never ran');
  assert.deepEqual(ctx.toolCalls, []);
  const [response] = outcome.refused;
  assert.equal(response.success, false);
  assert.equal(response.errorCode, 'BIND_AMBIGUOUS');
  assert.equal(response.mayHaveExecuted, false);
  assert.equal(response.outcome, 'failed');
  assert.equal(response.candidateCount, 3);
  assert.match(response.error, /^text="Add to cart" matches 3 elements, so nothing was executed\. Candidates:\n/);
  assert.match(response.error, /^e\d+ link "Add to cart" \[Blue mug\]$/m);
  assert.match(response.error, /^e\d+ link "Add to cart" \[Red mug\]$/m);
  assert.match(response.error, /^e\d+ link "Add to cart" \[Green mug\]$/m);
  assert.match(response.error, /Retry with one of these refs as the selector\.$/);

  // Candidates are written in document order and each ref works at once.
  const refs = refsIn(response.error);
  assert.deepEqual(refs.map((ref) => ctx.FSB.resolveRef(ref)), [cards.blue.add, cards.red.add, cards.green.add]);
  const retry = ctx.execute('click', { selector: refs[1] });
  assert.equal(retry.result.target, cards.red.add);
  assert.equal(cards.red.add.clicks, 1);
  assert.equal(cards.blue.add.clicks + cards.green.add.clicks, 0);
});

test('a missing name runs nothing and lists the closest names', () => {
  const ctx = loadContentScripts();
  buildCatalog(ctx);
  const none = ctx.execute('click', { selector: 'text=Checkout' });
  assert.equal(none.result, null);
  assert.equal(none.refused[0].errorCode, 'BIND_NOT_FOUND');
  assert.equal(none.refused[0].mayHaveExecuted, false);
  assert.match(none.refused[0].error, /^No visible, enabled interactive element is named text="Checkout", so nothing was executed\. Take a get_page_snapshot/);

  const near = ctx.execute('click', { selector: 'text=cart summary' });
  assert.equal(near.result, null);
  assert.equal(near.refused[0].errorCode, 'BIND_NOT_FOUND');
  assert.match(near.refused[0].error, /Closest names:\n/);
  assert.equal(refsIn(near.refused[0].error).length, 3);
  assert.deepEqual(ctx.toolCalls, []);

  // A quoted target binds by exact name only.
  const quoted = ctx.execute('click', { selector: 'text="Add"' });
  assert.equal(quoted.refused[0].errorCode, 'BIND_NOT_FOUND');
});

test('a control that can commit binds by name only when exact and unique in the whole document', () => {
  const ctx = loadContentScripts();
  const place = ctx.el('button', { id: 'place', type: 'submit' }, ['Place order']);
  ctx.mount(ctx.el('form', { id: 'checkout' }, [place]));
  assert.notEqual(ctx.FSB.classifyActionTargetRisk(place, {}), null, 'fixture: the button can commit');

  // Words only: needs confirmation, nothing runs, and the listed ref works.
  const byWords = ctx.execute('click', { selector: 'text=place' });
  assert.equal(byWords.result, null);
  assert.deepEqual(ctx.toolCalls, []);
  assert.equal(place.clicks, 0);
  const [refusal] = byWords.refused;
  assert.equal(refusal.errorCode, 'BIND_NEEDS_CONFIRMATION');
  assert.equal(refusal.mayHaveExecuted, false);
  assert.match(refusal.error, /^text="place" matched (e\d+) button "Place order", a control that can commit \([a-z_]+\), but it matched by its words rather than exactly, so nothing was executed\. If it is the right element, retry with e\d+ as the selector\.$/);
  const [ref] = refsIn(refusal.error.replace(/^.*?matched /, ''));
  assert.equal(ctx.FSB.resolveRef(ref), place);

  // Exact and unique: binds.
  const exact = ctx.execute('click', { selector: 'text=Place order' });
  assert.equal(exact.refused, null, exact.refused && exact.refused[0].error);
  assert.equal(exact.result.target, place);
  assert.equal(exact.bound.by, 'exact');
  assert.equal(place.clicks, 1);
});

test('a hidden copy or one in an open shadow root makes a commit-class name non-unique', () => {
  const ctx = loadContentScripts();
  const visible = ctx.el('button', { id: 'del', type: 'button' }, ['Delete']);
  const hidden = ctx.el('button', { id: 'del-mobile', type: 'button' }, ['Delete']);
  hidden.style.display = 'none';
  ctx.mount(visible, hidden);
  const outcome = ctx.execute('click', { selector: 'text=Delete' });
  assert.equal(outcome.result, null);
  assert.equal(outcome.refused[0].errorCode, 'BIND_NEEDS_CONFIRMATION');
  assert.match(outcome.refused[0].error, /but 2 elements in the page carry that exact name, hidden ones included/);
  assert.equal(visible.clicks + hidden.clicks, 0);

  const ctx2 = loadContentScripts();
  const lone = ctx2.el('button', { id: 'del', type: 'button' }, ['Delete']);
  const host = ctx2.el('my-panel', { id: 'panel' });
  const shadowCopy = ctx2.el('button', { type: 'button' }, ['Delete']);
  shadowCopy.style.display = 'none';
  attachShadow(host, [shadowCopy]);
  ctx2.mount(lone, host);
  const shadowed = ctx2.execute('click', { selector: 'text=Delete' });
  assert.equal(shadowed.refused[0].errorCode, 'BIND_NEEDS_CONFIRMATION');
  assert.equal(lone.clicks, 0);

  // Without the shadow copy the same exact name binds.
  host.shadowRoot = null;
  const alone = ctx2.execute('click', { selector: 'text=Delete' });
  assert.equal(alone.result.target, lone);
});

test('on a page too large to search whole, a commit-class name needs confirmation', () => {
  const ctx = loadContentScripts();
  const place = ctx.el('button', { id: 'place', type: 'button' }, ['Place order']);
  const filler = [];
  for (let i = 0; i < 20001; i++) filler.push(ctx.el('div'));
  ctx.mount(place, ctx.el('div', { id: 'filler' }, filler));
  const outcome = ctx.execute('click', { selector: 'text=Place order' });
  assert.equal(outcome.result, null);
  assert.equal(outcome.refused[0].errorCode, 'BIND_NEEDS_CONFIRMATION');
  assert.match(outcome.refused[0].error, /the page is too large to prove that name unique/);
  assert.equal(place.clicks, 0);
});

test('on a page too large to search whole, a name binds only when the whole document has it once', () => {
  // Two "Viewed" checkboxes and two "Reply" links, the second of each past
  // the part of the page the candidate search covers.
  const ctx = loadContentScripts();
  const viewed1 = ctx.el('input', { id: 'viewed-1', type: 'checkbox', 'aria-label': 'Viewed' });
  const reply1 = ctx.el('a', { id: 'reply-1', href: '/thread/1#reply' }, ['Reply']);
  const pricing = ctx.el('a', { id: 'pricing', href: '/pricing' }, ['Pricing']);
  const filler = [];
  for (let i = 0; i < 20000; i++) filler.push(ctx.el('div'));
  const viewed2 = ctx.el('input', { id: 'viewed-2', type: 'checkbox', 'aria-label': 'Viewed' });
  const reply2 = ctx.el('a', { id: 'reply-2', href: '/thread/2#reply' }, ['Reply']);
  ctx.mount(ctx.el('main', {}, [viewed1, reply1, pricing, ctx.el('div', { id: 'filler' }, filler), viewed2, reply2]));

  for (const [tool, target, first] of [['toggleCheckbox', 'text=Viewed', viewed1], ['click', 'text=Reply', reply1]]) {
    const outcome = ctx.execute(tool, { selector: target });
    assert.equal(outcome.result, null, `${target} is not bound to the first match`);
    assert.equal(outcome.refused[0].errorCode, 'BIND_NEEDS_CONFIRMATION');
    assert.match(outcome.refused[0].error, /the page is too large to prove that name unique/);
    const named = outcome.refused[0].error.match(/retry with (e\d+) as the selector/);
    assert.ok(named, outcome.refused[0].error);
    assert.equal(ctx.FSB.resolveRef(named[1]), first);
  }
  assert.equal(viewed1.checked || viewed2.checked, false);
  assert.equal(reply1.clicks + reply2.clicks, 0);

  // A name the whole document has once still binds.
  const unique = ctx.execute('click', { selector: 'text=Pricing' });
  assert.equal(unique.refused, null, unique.refused && unique.refused[0].error);
  assert.equal(unique.result.target, pricing);
});

test('type_text binds only text fields; check_box only toggles', () => {
  const ctx = loadContentScripts();
  const searchButton = ctx.el('button', { id: 'go', type: 'button' }, ['Search']);
  const searchField = ctx.el('input', { id: 'q', type: 'search', placeholder: 'Search products' });
  ctx.mount(searchButton, searchField);
  const typed = ctx.execute('type', { selector: 'text=Search', text: 'mug' });
  assert.equal(typed.result.target, searchField, 'the button named exactly "Search" is not a field');
  assert.equal(typed.bound.role, 'searchbox');

  const ctx2 = loadContentScripts();
  ctx2.mount(ctx2.el('button', { id: 'sub', type: 'button' }, ['Subscribe']));
  const noField = ctx2.execute('type', { selector: 'text=Subscribe', text: 'x' });
  assert.equal(noField.refused[0].errorCode, 'BIND_NOT_FOUND');
  assert.match(noField.refused[0].error, /^No visible, enabled text field is named/);
  assert.deepEqual(ctx2.toolCalls, []);

  const ctx3 = loadContentScripts();
  const box = ctx3.el('input', { id: 'remember', type: 'checkbox' });
  ctx3.mount(ctx3.el('label', { id: 'remember-label' }, [box, 'Remember me']), ctx3.el('a', { href: '/remember' }, ['Remember me']));
  const toggled = ctx3.execute('toggleCheckbox', { selector: 'text=Remember me' });
  assert.equal(toggled.result.target, box, 'the link of the same name is not a toggle');
  assert.equal(toggled.bound.role, 'checkbox');
});

test('password and vault-filled fields are never bound by name, but still work by selector', () => {
  const ctx = loadContentScripts();
  const pw = ctx.el('input', { id: 'pw', type: 'password', 'aria-label': 'Password' });
  const user = ctx.el('input', { id: 'user', type: 'text', 'aria-label': 'Username' });
  const hint = ctx.el('input', { id: 'hint', type: 'text', 'aria-label': 'Password hint' });
  ctx.mount(ctx.el('form', { id: 'login' }, [user, pw]), hint);
  const byName = ctx.execute('type', { selector: 'text=Password', text: 'secret' });
  assert.equal(byName.result, null);
  assert.equal(byName.refused[0].errorCode, 'BIND_NOT_FOUND');
  assert.match(byName.refused[0].error, /names a password, payment or vault-filled field, which is never bound by name/);
  assert.equal(hint.value, '', 'a field matching only by words is not bound in its place');
  assert.equal(refsIn(byName.refused[0].error).some((ref) => ctx.FSB.resolveRef(ref) === pw), false,
    'the password field is never listed');
  assert.equal(/^e\d+ textbox "Password"/m.test(byName.refused[0].error), false);
  assert.equal(pw.value, '');

  ctx.FSB.noteVaultFilled(user);
  const vault = ctx.execute('type', { selector: 'text=Username', text: 'x' });
  assert.equal(vault.refused[0].errorCode, 'BIND_NOT_FOUND');
  assert.equal(user.value, '');

  const bySelector = ctx.execute('type', { selector: '#pw', text: 'secret' });
  assert.equal(bySelector.refused, null);
  assert.equal(bySelector.result.target, pw);
  assert.equal(bySelector.bound, null);
});

test('a file input is never bound by name, and its refusal points to upload_file', () => {
  const ctx = loadContentScripts();
  const cv = ctx.el('input', { id: 'cv', type: 'file', 'aria-label': 'Upload resume' });
  ctx.mount(ctx.el('form', { id: 'apply' }, [cv]));
  const byName = ctx.execute('click', { selector: 'text=Upload resume' });
  assert.equal(byName.result, null);
  assert.equal(byName.refused[0].errorCode, 'BIND_NOT_FOUND');
  assert.equal(byName.refused[0].error,
    'text="Upload resume" names a file input, which is never bound by name, so nothing was executed. '
      + 'Use upload_file with a CSS selector from get_dom_snapshot.');
  assert.deepEqual(ctx.toolCalls, []);

  // A password field with the same name keeps the stricter refusal.
  const ctx2 = loadContentScripts();
  const file = ctx2.el('input', { id: 'key-file', type: 'file', 'aria-label': 'Key' });
  const secret = ctx2.el('input', { id: 'key', type: 'password', 'aria-label': 'Key' });
  ctx2.mount(ctx2.el('form', { id: 'unlock' }, [file, secret]));
  const shared = ctx2.execute('click', { selector: 'text=Key' });
  assert.equal(shared.refused[0].errorCode, 'BIND_NOT_FOUND');
  assert.match(shared.refused[0].error, /names a password, payment or vault-filled field, which is never bound by name/);
  assert.deepEqual(ctx2.toolCalls, []);
});

test('click text no longer picks the last match: ambiguity lists candidates', () => {
  const ctx = loadContentScripts();
  const first = ctx.el('button', { id: 'save-1', type: 'button' }, ['Save']);
  const second = ctx.el('button', { id: 'save-2', type: 'button' }, ['Save']);
  ctx.mount(ctx.el('section', { 'aria-label': 'Profile' }, [first]), ctx.el('section', { 'aria-label': 'Billing' }, [second]));
  const outcome = ctx.execute('click', { text: 'Save' });
  assert.equal(outcome.result, null);
  assert.equal(first.clicks + second.clicks, 0, 'nothing clicked, not even the last match');
  assert.equal(outcome.refused[0].errorCode, 'BIND_AMBIGUOUS');
  assert.match(outcome.refused[0].error, /^e\d+ button "Save" \[Profile\]$/m);
  assert.match(outcome.refused[0].error, /^e\d+ button "Save" \[Billing\]$/m);

  // A unique text target still clicks, through the ref, with text removed.
  const ctx2 = loadContentScripts();
  const pricing = ctx2.el('a', { id: 'pricing', href: '/pricing' }, ['Pricing']);
  ctx2.mount(pricing);
  const unique = ctx2.execute('click', { text: 'pricing' });
  assert.equal(unique.result.target, pricing);
  assert.equal(unique.params.text, undefined);
  assert.match(unique.params.selector, /^e\d+$/);

  // The click tool's own text branch binds through the same binder.
  const clickBody = SOURCES.actions.slice(SOURCES.actions.indexOf('  click: async (params) => {'));
  const textBranch = clickBody.slice(0, clickBody.indexOf('// Support selector cascade'));
  assert.match(textBranch, /FSB\.bindTargetByName\(params\.text, 'click'\)/);
  assert.equal(/createTreeWalker|candidates\.length - 1/.test(textBranch), false);
});

test('page elements stamped data-fsb-role stay bindable; FSB\'s own UI is not', () => {
  // A snapshot of Google Docs stamps data-fsb-role on the editor column; a
  // button inside it is a page control.
  const ctx = loadContentScripts();
  const insert = ctx.el('button', { id: 'insert', type: 'button' }, ['Insert table']);
  const editor = ctx.el('div', { id: 'editor', class: 'kix-appview-editor', 'data-fsb-role': 'document-body' }, [insert]);
  editor.dataset.fsbRole = 'document-body';   // as getFilteredElements writes it
  const fsbButton = ctx.el('button', { id: 'fsb-stop', type: 'button' }, ['Stop overlay']);
  ctx.mount(editor, ctx.el('div', { id: 'fsb-progress-host' }, [fsbButton]));
  const bound = ctx.execute('click', { selector: 'text=Insert table' });
  assert.equal(bound.refused, null, bound.refused && bound.refused[0].error);
  assert.equal(bound.result.target, insert);

  const own = ctx.execute('click', { selector: 'text=Stop overlay' });
  assert.equal(own.result, null, 'a control inside an FSB host is never bound');
  assert.equal(own.refused[0].errorCode, 'BIND_NOT_FOUND');
  assert.equal(fsbButton.clicks, 0);
});

test('an ordinal picks by position only within one repeated list', () => {
  const ctx = loadContentScripts();
  const cards = buildCatalog(ctx);
  const second = ctx.execute('click', { selector: 'text=2nd Add to cart' });
  assert.equal(second.refused, null, second.refused && second.refused[0].error);
  assert.equal(second.result.target, cards.red.add);
  assert.equal(second.bound.by, 'ordinal');
  const last = ctx.execute('click', { selector: 'text=last add to cart' });
  assert.equal(last.result.target, cards.green.add);

  // A matching link outside the list makes the position ambiguous.
  ctx.mount(ctx.el('header', {}, [ctx.el('a', { id: 'header-add', href: '/cart?add=any' }, ['Add to cart'])]));
  const mixed = ctx.execute('click', { selector: 'text=third Add to cart' });
  assert.equal(mixed.result, null);
  assert.equal(mixed.refused[0].errorCode, 'BIND_AMBIGUOUS');
  assert.match(mixed.refused[0].error, /are not one repeated list/);
});

test('a leading position word is part of the name when only one element carries the rest', () => {
  // "Last name" with only a "Name" field is a missing field, not the last of one.
  const ctx = loadContentScripts();
  const name = ctx.el('input', { id: 'name', type: 'text', 'aria-label': 'Name' });
  const email = ctx.el('input', { id: 'email', type: 'text', 'aria-label': 'Email' });
  ctx.mount(ctx.el('form', { id: 'contact' }, [name, email]));
  for (const target of ['text=Last name', 'text=First name']) {
    const outcome = ctx.execute('type', { selector: target, text: 'Lovelace' });
    assert.equal(outcome.result, null, `${target} is not bound to the lone Name field`);
    assert.equal(outcome.refused[0].errorCode, 'BIND_NOT_FOUND');
    assert.equal(refsIn(outcome.refused[0].error).some((ref) => ctx.FSB.resolveRef(ref) === name), true,
      'the Name field is listed as a candidate');
  }
  assert.equal(name.value, '');
  assert.deepEqual(ctx.toolCalls, []);

  // One "Add to cart" is not a list either; nothing is clicked.
  const ctx2 = loadContentScripts();
  const add = ctx2.el('button', { id: 'only-add', type: 'button' }, ['Add to cart']);
  ctx2.mount(add);
  const single = ctx2.execute('click', { selector: 'text=first Add to cart' });
  assert.equal(single.result, null);
  assert.equal(add.clicks, 0);
});

test('a text field picked by position is confirmed before anything is typed', () => {
  // Two "Name" fields in one repeated list: "Last name" could be the second
  // one or a field the page lacks, so the bind asks for the ref.
  const ctx = loadContentScripts();
  const shipping = ctx.el('input', { id: 'ship-name', type: 'text', 'aria-label': 'Name' });
  const billing = ctx.el('input', { id: 'bill-name', type: 'text', 'aria-label': 'Name' });
  ctx.mount(ctx.el('form', { id: 'checkout' }, [
    ctx.el('fieldset', { id: 'ship' }, [shipping]),
    ctx.el('fieldset', { id: 'bill' }, [billing])
  ]));
  const outcome = ctx.execute('type', { selector: 'text=Last name', text: 'Lovelace' });
  assert.equal(outcome.result, null);
  assert.equal(outcome.refused[0].errorCode, 'BIND_NEEDS_CONFIRMATION');
  const named = outcome.refused[0].error.match(/retry with (e\d+) as the selector/);
  assert.ok(named, outcome.refused[0].error);
  assert.equal(ctx.FSB.resolveRef(named[1]), billing, 'the field the position picked is named by ref');
  assert.equal(shipping.value + billing.value, '');
  assert.deepEqual(ctx.toolCalls, []);
});

test('a text field matched with help from nearby text is confirmed before anything is typed', () => {
  // "last" in the form's own text must not turn "Last name" into the Name field.
  const ctx = loadContentScripts();
  const name = ctx.el('input', { id: 'name', type: 'text', 'aria-label': 'Name' });
  const email = ctx.el('input', { id: 'email', type: 'text', 'aria-label': 'Email' });
  ctx.mount(ctx.el('form', { id: 'contact' }, [
    ctx.el('h2', {}, ['Contact us']),
    ctx.el('p', {}, ['Use the name on your last invoice.']),
    name, email
  ]));
  const outcome = ctx.execute('type', { selector: 'text=Last name', text: 'Lovelace' });
  assert.equal(outcome.result, null);
  assert.equal(outcome.refused[0].errorCode, 'BIND_NEEDS_CONFIRMATION');
  assert.match(outcome.refused[0].error, /with help from nearby text/);
  const named = outcome.refused[0].error.match(/retry with (e\d+) as the selector/);
  assert.ok(named, outcome.refused[0].error);
  assert.equal(ctx.FSB.resolveRef(named[1]), name, 'the field the nearby text picked is named by ref');
  assert.equal(name.value + email.value, '');
  assert.deepEqual(ctx.toolCalls, []);

  // A click matched the same way still runs ("Add to cart blue mug").
  const ctx2 = loadContentScripts();
  const cards = buildCatalog(ctx2);
  const clicked = ctx2.execute('click', { selector: 'text=Add to cart blue mug' });
  assert.equal(clicked.refused, null);
  assert.equal(clicked.result.target, cards.blue.add);
});

// A div made clickable by script alone: no role, handler attribute, tab stop
// or href, only a pointer cursor.
function scriptClickable(ctx, text, attrs = {}) {
  const node = ctx.el('div', attrs, [text]);
  node.style.cursor = 'pointer';
  return node;
}

test('a script-clickable div with a pointer cursor binds for the click verbs', () => {
  const ctx = loadContentScripts();
  const follow = scriptClickable(ctx, 'Follow', { class: 'css-1x2y3z' });
  const replies = scriptClickable(ctx, 'Show 3 replies');
  ctx.mount(ctx.el('div', {}, [ctx.el('span', {}, ['Ada Lovelace']), follow]), replies);

  // "Follow" can commit, so it binds only as an exact name unique in the page.
  const bySelector = ctx.execute('click', { selector: 'text=Follow' });
  assert.equal(bySelector.refused, null, bySelector.refused && bySelector.refused[0].error);
  assert.equal(bySelector.result.target, follow);
  assert.equal(bySelector.bound.by, 'exact');
  assert.equal(follow.clicks, 1);

  const byText = ctx.execute('click', { text: 'follow' });
  assert.equal(byText.refused, null, byText.refused && byText.refused[0].error);
  assert.equal(byText.result.target, follow);
  assert.equal(follow.clicks, 2);

  // A non-commit pointer target also binds by its words.
  const words = ctx.execute('click', { text: 'show replies' });
  assert.equal(words.result.target, replies);
  assert.equal(words.bound.by, 'match');

  // A pointer element nested in another pointer match collapses to the inner one.
  const ctx2 = loadContentScripts();
  const label = ctx2.el('span', {}, ['Follow']);
  label.style.cursor = 'pointer';
  const outer = ctx2.el('div', {}, [label]);
  outer.style.cursor = 'pointer';
  outer.setAttribute('aria-label', 'Follow');
  ctx2.mount(outer);
  const nested = ctx2.execute('click', { text: 'Follow' });
  assert.equal(nested.refused, null, nested.refused && nested.refused[0].error);
  assert.equal(nested.result.target, label);
});

test('without a pointer cursor, or for type_text, the same div is not bound', () => {
  const ctx = loadContentScripts();
  const plain = ctx.el('div', {}, ['Follow']);
  ctx.mount(plain);
  const notClickable = ctx.execute('click', { text: 'Follow' });
  assert.equal(notClickable.result, null);
  assert.equal(notClickable.refused[0].errorCode, 'BIND_NOT_FOUND');
  assert.equal(plain.clicks, 0);

  const ctx2 = loadContentScripts();
  ctx2.mount(scriptClickable(ctx2, 'Follow'));
  const typed = ctx2.execute('type', { selector: 'text=Follow', text: 'x' });
  assert.equal(typed.result, null);
  assert.equal(typed.refused[0].errorCode, 'BIND_NOT_FOUND');
  assert.match(typed.refused[0].error, /^No visible, enabled text field is named/);
  const boxed = ctx2.execute('toggleCheckbox', { selector: 'text=Follow' });
  assert.equal(boxed.refused[0].errorCode, 'BIND_NOT_FOUND');
  assert.deepEqual(ctx2.toolCalls, []);
});

test('a commit-class pointer div needs confirmation unless its name is exact and unique', () => {
  const ctx = loadContentScripts();
  const del = scriptClickable(ctx, 'Delete comment');
  ctx.mount(del);
  assert.notEqual(ctx.FSB.classifyActionTargetRisk(del, {}), null, 'fixture: the div can commit');
  const byWords = ctx.execute('click', { text: 'delete' });
  assert.equal(byWords.result, null);
  assert.equal(byWords.refused[0].errorCode, 'BIND_NEEDS_CONFIRMATION');
  assert.match(byWords.refused[0].error, /^text="delete" matched e\d+ div "Delete comment", a control that can commit/);
  assert.equal(del.clicks, 0);

  const exact = ctx.execute('click', { selector: 'text=Delete comment' });
  assert.equal(exact.refused, null, exact.refused && exact.refused[0].error);
  assert.equal(exact.result.target, del);

  // A hidden pointer copy with the same exact name makes it non-unique.
  const copy = scriptClickable(ctx, 'Delete comment');
  copy.style.display = 'none';
  ctx.mount(copy);
  const twice = ctx.execute('click', { selector: 'text=Delete comment' });
  assert.equal(twice.refused[0].errorCode, 'BIND_NEEDS_CONFIRMATION');
  assert.match(twice.refused[0].error, /2 elements in the page carry that exact name/);
  assert.equal(del.clicks, 1);
});

test('text inside a control that can commit is confirmed, and the control is offered by ref', () => {
  // The browser passes the button's pointer cursor down to its spans, so
  // "Proceed" alone is a pointer target whose click reaches the button.
  const pointerSpan = (ctx, text) => {
    const span = ctx.el('span', {}, [text]);
    span.style.cursor = 'pointer';
    return span;
  };
  const ctx = loadContentScripts();
  const submit = ctx.el('button', { id: 'go', type: 'submit' },
    [pointerSpan(ctx, 'Proceed'), ' ', pointerSpan(ctx, '$42.00')]);
  submit.style.cursor = 'pointer';
  ctx.mount(ctx.el('form', { id: 'checkout', action: '/checkout' },
    [ctx.el('input', { id: 'email', type: 'text', 'aria-label': 'Email' }), submit]));
  const proceed = ctx.execute('click', { selector: 'text=Proceed' });
  assert.equal(proceed.result, null);
  assert.equal(proceed.refused[0].errorCode, 'BIND_NEEDS_CONFIRMATION');
  assert.match(proceed.refused[0].error, /^text="Proceed" matched text inside e\d+ button "Proceed \$42\.00", a control that can commit \(form_submit\)/);
  const named = proceed.refused[0].error.match(/retry with (e\d+) as the selector/);
  assert.ok(named, proceed.refused[0].error);
  assert.equal(ctx.FSB.resolveRef(named[1]), submit, 'the button itself is offered');
  assert.deepEqual(ctx.toolCalls, []);

  // A download link labelled by a span is confirmed the same way.
  const ctx2 = loadContentScripts();
  const fileLink = ctx2.el('a', { id: 'dl', href: '/figures-q3.csv', download: '' },
    [pointerSpan(ctx2, 'Q3 figures'), ' ', pointerSpan(ctx2, 'CSV')]);
  ctx2.mount(ctx2.el('main', {}, [fileLink]));
  const fetched = ctx2.execute('click', { selector: 'text=Q3 figures' });
  assert.equal(fetched.result, null);
  assert.equal(fetched.refused[0].errorCode, 'BIND_NEEDS_CONFIRMATION');
  assert.match(fetched.refused[0].error, /a control that can commit \(download\)/);
  assert.equal(ctx2.FSB.resolveRef(fetched.refused[0].error.match(/retry with (e\d+) as the selector/)[1]), fileLink);
  assert.deepEqual(ctx2.toolCalls, []);

  // Text inside a plain navigation link still binds and clicks.
  const ctx3 = loadContentScripts();
  const title = pointerSpan(ctx3, 'Blue mug');
  const link = ctx3.el('a', { id: 'mug', href: '/products/blue-mug' }, [title, ' ', pointerSpan(ctx3, '$12')]);
  ctx3.mount(ctx3.el('main', {}, [link]));
  const opened = ctx3.execute('click', { selector: 'text=Blue mug' });
  assert.equal(opened.refused, null, opened.refused && opened.refused[0].error);
  assert.equal(opened.result.target, title);
});

test('reads bind any named element, including headings', () => {
  const ctx = loadContentScripts();
  const heading = ctx.el('h2', { id: 'total-h' }, ['Order total']);
  ctx.mount(ctx.el('div', {}, [heading, ctx.el('p', {}, ['$24.00'])]));
  const read = ctx.execute('getText', { selector: 'text=order total' });
  assert.equal(read.result.target, heading);
  assert.equal(read.bound.role, 'heading');
});

test('the refusal text keeps its candidates through mapFSBError', async () => {
  const errorsUrl = pathToFileURL(path.join(repoRoot, 'mcp', 'build', 'errors.js')).href;
  const { mapFSBError } = await import(errorsUrl);
  const ctx = loadContentScripts();
  buildCatalog(ctx);
  const [ambiguous] = ctx.execute('click', { selector: 'text=Add to cart' }).refused;
  const mapped = mapFSBError(ambiguous);
  assert.equal(mapped.isError, true);
  const text = mapped.content[0].text;
  assert.match(text, /^Detected: Target name matched more than one element\n/);
  for (const ref of refsIn(ambiguous.error)) assert.ok(text.includes(`${ref} link "Add to cart"`), `${ref} survives`);
  assert.match(text, /\nNext action: Nothing was executed\. Retry with one of the listed refs/);
  assert.equal(text.includes('Page navigation'), false);
  assert.equal(text.includes('Raw error:'), false, 'the error is shown once');

  const [missing] = ctx.execute('click', { selector: 'text=Checkout' }).refused;
  assert.match(mapFSBError(missing).content[0].text, /^Detected: Target name matched no element\n/);

  const ctx2 = loadContentScripts();
  ctx2.mount(ctx2.el('form', {}, [ctx2.el('button', { type: 'submit' }, ['Place order'])]));
  const [confirm] = ctx2.execute('click', { selector: 'text=place' }).refused;
  const confirmText = mapFSBError(confirm).content[0].text;
  assert.match(confirmText, /^Detected: Target name matched a control that can commit\n/);
  assert.match(confirmText, /retry with e\d+ as the selector/);
});

test('the journal keeps the binding outcome of an action', () => {
  const recorder = require(path.join(repoRoot, 'extension', 'utils', 'mcp-session-recorder.js'));
  const bound = { ref: 'e1001', role: 'link', name: 'Pricing', by: 'exact' };
  const kept = recorder.projectJournalResult({ success: true, bound, clicked: 'e1001', elementInfo: { tag: 'A' } },
    { selector: 'text=Pricing' }, 'journal-action-v1');
  assert.deepEqual(kept.bound, bound);
  assert.equal(kept.elementInfo, undefined);
  const refused = recorder.projectJournalResult({ success: false, errorCode: 'BIND_AMBIGUOUS', error: 'x', candidateCount: 3 },
    { selector: 'text=Add to cart' }, 'journal-action-v1');
  assert.equal(refused.errorCode, 'BIND_AMBIGUOUS');
  assert.equal(refused.candidateCount, 3);
});

test('the autopilot click schema describes text as a name that binds one element', () => {
  const definitions = require('../extension/ai/tool-definitions.js');
  const click = definitions.getToolByName('click');
  const textParam = click.inputSchema.properties.text.description;
  for (const description of [click.description, textParam]) {
    assert.doesNotMatch(description, /first visible/i, 'no first-match claim');
    assert.match(description, /candidate refs/);
  }
  assert.doesNotMatch(textParam, /substring/i);
});

test('the suite runs once in the npm test chain and the refinements command list', () => {
  const pkg = JSON.parse(read('package.json'));
  const command = 'node tests/name-binding.test.js';
  assert.equal(pkg.scripts.test.split(' && ').filter((cmd) => cmd === command).length, 1);
  assert.equal(read('tests/delegation-phase-contract.test.js').split(`'${command}',`).length - 1, 1);
});
