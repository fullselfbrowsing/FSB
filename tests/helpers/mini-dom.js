'use strict';

/**
 * A small DOM for page tests that run real extension page scripts in a vm
 * context: elements parsed from real HTML, with ids, classes, attributes,
 * dataset, hidden, value (clearing a file input empties its files),
 * checked (a radio button unchecks the others of its name), disabled,
 * a select's options and which one is chosen,
 * text, innerHTML (set: parsed like the page's HTML; get: the children
 * written out again), focus, events that
 * bubble to the document, closest() and querySelectorAll() for simple
 * selectors (tag, #id, .class, [attr] and [attr="value"], one inside
 * another, comma lists).
 *
 * It is not a browser: no layout, no CSS. offsetParent is null when the
 * element or an ancestor is hidden (the hidden attribute or the class
 * 'hidden'), which is how page code tells visible controls apart.
 *
 *   const { createDocument } = require('./helpers/mini-dom');
 *   const document = createDocument('<div id="a"><button>Go</button></div>');
 *   document.getElementById('a').querySelector('button').click();
 */

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
// A browser reads the content of these elements as plain text, without entities or tags.
const RAW_TEXT = new Set(['script', 'style']);
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', middot: '·', hellip: '…' };

function decode(text) {
  return String(text).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, name) => {
    if (name[0] === '#') {
      const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : all;
    }
    return Object.prototype.hasOwnProperty.call(ENTITIES, name) ? ENTITIES[name] : all;
  });
}

function camelToData(name) {
  return 'data-' + name.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());
}

function dataToCamel(name) {
  return name.slice(5).replace(/-([a-z])/g, (all, c) => c.toUpperCase());
}

// One compound selector: tag, #id, .class and [attr] / [attr="value"] parts.
function parseSelector(text) {
  const parts = { tag: null, id: null, classes: [], attrs: [] };
  const re = /([a-zA-Z][a-zA-Z0-9-]*)|#([\w-]+)|\.([\w-]+)|\[([\w-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/g;
  let match;
  let consumed = '';
  while ((match = re.exec(text))) {
    consumed += match[0];
    if (match[1]) parts.tag = match[1].toUpperCase();
    else if (match[2]) parts.id = match[2];
    else if (match[3]) parts.classes.push(match[3]);
    else if (match[4]) parts.attrs.push([match[4], match[5] ?? match[6] ?? match[7] ?? null]);
  }
  if (consumed !== text) throw new Error('mini-dom: unsupported selector ' + JSON.stringify(text));
  return parts;
}

function matchesOne(element, text) {
  const s = parseSelector(text);
  if (s.tag && element.tagName !== s.tag) return false;
  if (s.id && element.id !== s.id) return false;
  if (s.classes.some((name) => !element.classList.contains(name))) return false;
  return s.attrs.every(([name, value]) => element.hasAttribute(name) && (value === null || element.getAttribute(name) === value));
}

function matches(element, selectorList) {
  if (!element || element.nodeType !== 1) return false;
  return selectorList.split(',').map((part) => part.trim()).filter(Boolean).some((one) => {
    // '#a .b': the last part is the element, the others are ancestors of it, in order.
    const parts = one.match(/(?:\[[^\]]*\]|[^\s[])+/g);
    if (!matchesOne(element, parts.pop())) return false;
    let above = element.parentNode;
    while (parts.length) {
      while (above && !(above.nodeType === 1 && matchesOne(above, parts[parts.length - 1]))) above = above.parentNode;
      if (!above) return false;
      parts.pop();
      above = above.parentNode;
    }
    return true;
  });
}

class Node {
  constructor(document, nodeType) {
    this.ownerDocument = document;
    this.nodeType = nodeType;
    this.parentNode = null;
    this.childNodes = [];
  }

  get parentElement() {
    return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null;
  }

  get firstChild() {
    return this.childNodes[0] || null;
  }

  get textContent() {
    return this.childNodes.map((child) => child.textContent).join('');
  }

  set textContent(value) {
    for (const child of this.childNodes) child.parentNode = null;
    this.childNodes = [];
    const text = String(value == null ? '' : value);
    if (text) this.appendChild(this.ownerDocument.createTextNode(text));
  }

  appendChild(child) {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this.childNodes.push(child);
    return child;
  }

  insertBefore(child, before) {
    if (!before) return this.appendChild(child);
    if (child.parentNode) child.parentNode.removeChild(child);
    const index = this.childNodes.indexOf(before);
    child.parentNode = this;
    this.childNodes.splice(index < 0 ? this.childNodes.length : index, 0, child);
    return child;
  }

  removeChild(child) {
    const index = this.childNodes.indexOf(child);
    if (index >= 0) this.childNodes.splice(index, 1);
    child.parentNode = null;
    return child;
  }

  append(...nodes) {
    for (const node of nodes) this.appendChild(typeof node === 'string' ? this.ownerDocument.createTextNode(node) : node);
  }

  replaceChildren(...nodes) {
    for (const child of this.childNodes.slice()) this.removeChild(child);
    this.append(...nodes);
  }

  before(node) {
    if (this.parentNode) this.parentNode.insertBefore(node, this);
  }

  replaceWith(node) {
    this.before(node);
    this.remove();
  }

  remove() {
    if (this.parentNode) this.parentNode.removeChild(this);
  }

  contains(node) {
    for (let current = node; current; current = current.parentNode) if (current === this) return true;
    return false;
  }
}

class Text extends Node {
  constructor(document, text) {
    super(document, 3);
    this.nodeValue = String(text);
  }

  get textContent() {
    return this.nodeValue;
  }

  set textContent(value) {
    this.nodeValue = String(value == null ? '' : value);
  }
}

class Element extends Node {
  constructor(document, tagName) {
    super(document, 1);
    this.tagName = String(tagName).toUpperCase();
    this.attributes = new Map();
    this.listeners = new Map();
    this.style = {
      props: {},
      setProperty(name, value) { this.props[name] = String(value); },
      getPropertyValue(name) { return this.props[name] || ''; },
      removeProperty(name) { delete this.props[name]; },
    };
    this._value = null;
    this._chosen = undefined;   // a select's option: undefined as the page wrote it, null for none
    this._checked = null;
    const element = this;
    this.dataset = new Proxy({}, {
      get: (target, name) => (typeof name === 'string' && element.hasAttribute(camelToData(name)) ? element.getAttribute(camelToData(name)) : undefined),
      set: (target, name, value) => { element.setAttribute(camelToData(String(name)), String(value)); return true; },
      deleteProperty: (target, name) => { element.removeAttribute(camelToData(String(name))); return true; },
      has: (target, name) => element.hasAttribute(camelToData(String(name))),
      ownKeys: () => Array.from(element.attributes.keys()).filter((name) => name.startsWith('data-')).map(dataToCamel),
      getOwnPropertyDescriptor: (target, name) => (element.hasAttribute(camelToData(String(name)))
        ? { enumerable: true, configurable: true, value: element.getAttribute(camelToData(String(name))) } : undefined),
    });
    this.classList = {
      contains: (name) => element.className.split(/\s+/).includes(name),
      add: (...names) => names.forEach((name) => { if (!element.classList.contains(name)) element.className = (element.className + ' ' + name).trim(); }),
      remove: (...names) => { element.className = element.className.split(/\s+/).filter((c) => c && !names.includes(c)).join(' '); },
      toggle: (name, force) => {
        const on = force === undefined ? !element.classList.contains(name) : !!force;
        if (on) element.classList.add(name); else element.classList.remove(name);
        return on;
      },
    };
  }

  getAttribute(name) {
    return this.attributes.has(name) ? this.attributes.get(name) : null;
  }

  setAttribute(name, value) {
    this.attributes.set(String(name), String(value));
  }

  removeAttribute(name) {
    this.attributes.delete(String(name));
  }

  hasAttribute(name) {
    return this.attributes.has(String(name));
  }

  get id() { return this.getAttribute('id') || ''; }
  set id(value) { this.setAttribute('id', value); }
  get className() { return this.getAttribute('class') || ''; }
  set className(value) { this.setAttribute('class', value); }
  get hidden() { return this.hasAttribute('hidden'); }
  set hidden(value) { if (value) this.setAttribute('hidden', ''); else this.removeAttribute('hidden'); }
  get disabled() { return this.hasAttribute('disabled'); }
  set disabled(value) { if (value) this.setAttribute('disabled', ''); else this.removeAttribute('disabled'); }
  get type() { return this.getAttribute('type') || (this.tagName === 'INPUT' ? 'text' : this.tagName === 'BUTTON' ? 'submit' : ''); }
  set type(value) { this.setAttribute('type', value); }
  get placeholder() { return this.getAttribute('placeholder') || ''; }
  set placeholder(value) { this.setAttribute('placeholder', value); }

  get value() {
    if (this.tagName === 'SELECT') {
      const chosen = this.selectedOptions[0];
      return chosen ? chosen.value : '';
    }
    if (this.tagName === 'OPTION') return this.hasAttribute('value') ? this.getAttribute('value') : this.textContent;
    if (this._value !== null) return this._value;
    if (this.tagName === 'TEXTAREA') return this.textContent;
    return this.getAttribute('value') || '';
  }

  set value(value) {
    const text = String(value == null ? '' : value);
    if (this.tagName === 'SELECT') {
      this._chosen = this.options.find((option) => option.value === text) || null;
      return;
    }
    // An option's value is its value attribute, as in a browser.
    if (this.tagName === 'OPTION') {
      this.setAttribute('value', text);
      return;
    }
    // A page may only clear a file input, which drops the files it holds.
    if (this.tagName === 'INPUT' && this.type === 'file') {
      if (text === '') this.files = [];
      return;
    }
    this._value = text;
  }

  // A select shows one option: the one chosen last, while it is still in the
  // list, else the one marked selected, else the first. It shows none only
  // after its value was set to something that is not in the list.
  get options() { return this.tagName === 'SELECT' ? this.querySelectorAll('option') : undefined; }
  get selectedOptions() {
    if (this.tagName !== 'SELECT') return undefined;
    const options = this.options;
    if (this._chosen === null) return [];
    const chosen = options.includes(this._chosen) ? this._chosen : options.find((option) => option.hasAttribute('selected')) || options[0];
    return chosen ? [chosen] : [];
  }
  get selectedIndex() { return this.tagName === 'SELECT' ? this.options.indexOf(this.selectedOptions[0]) : undefined; }
  get selected() { const select = this.closest('select'); return !!select && select.selectedOptions[0] === this; }
  set selected(value) { const select = this.closest('select'); if (select && value) select._chosen = this; }

  // A select with nothing chosen shows the first option it is given.
  appendChild(child) {
    if (this.tagName === 'SELECT' && this._chosen === null) this._chosen = undefined;
    return super.appendChild(child);
  }

  get checked() { return this._checked === null ? this.hasAttribute('checked') : this._checked; }
  set checked(value) { this._checked = !!value; }

  get children() { return this.childNodes.filter((child) => child.nodeType === 1); }
  get firstElementChild() { return this.children[0] || null; }

  get innerHTML() { return this.childNodes.map(serialize).join(''); }

  set innerHTML(html) {
    for (const child of this.childNodes) child.parentNode = null;
    this.childNodes = [];
    parseInto(this.ownerDocument, this, String(html == null ? '' : html));
  }

  get offsetParent() {
    for (let current = this; current && current.nodeType === 1; current = current.parentNode) {
      if (current.hidden || current.classList.contains('hidden')) return null;
    }
    return this.parentNode;
  }

  addEventListener(type, listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(listener);
  }

  removeEventListener(type, listener) {
    const list = this.listeners.get(type) || [];
    const index = list.indexOf(listener);
    if (index >= 0) list.splice(index, 1);
  }

  dispatchEvent(event) {
    return dispatch(this, event);
  }

  click() {
    if (this.disabled) return false;
    const toggles = this.tagName === 'INPUT' && (this.type === 'checkbox' || this.type === 'radio');
    const before = toggles ? this.checked : null;
    if (toggles && this.type === 'radio') {
      // A radio button unchecks the others of its name.
      const name = this.getAttribute('name');
      if (name) {
        Element.prototype.querySelectorAll.call(this.ownerDocument, 'input[name="' + name + '"]')
          .forEach((other) => { if (other !== this) other.checked = false; });
      }
      this.checked = true;
    } else if (toggles) {
      this.checked = !this.checked;
    }
    const result = dispatch(this, makeEvent('click'));
    if (toggles && this.checked !== before) dispatch(this, makeEvent('change'));
    return result;
  }

  focus() {
    if (this.disabled) return;
    this.ownerDocument.activeElement = this;
  }

  blur() {
    if (this.ownerDocument.activeElement === this) this.ownerDocument.activeElement = this.ownerDocument.body;
  }

  closest(selector) {
    for (let current = this; current && current.nodeType === 1; current = current.parentNode) {
      if (matches(current, selector)) return current;
    }
    return null;
  }

  matches(selector) {
    return matches(this, selector);
  }

  querySelectorAll(selector) {
    const found = [];
    const walk = (node) => {
      for (const child of node.childNodes) {
        if (child.nodeType !== 1) continue;
        if (matches(child, selector)) found.push(child);
        walk(child);
      }
    };
    walk(this);
    return found;
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }
}

function makeEvent(type, init) {
  const event = Object.assign({
    type,
    bubbles: true,
    defaultPrevented: false,
    propagationStopped: false,
    target: null,
    currentTarget: null,
  }, init || {});
  event.preventDefault = () => { event.defaultPrevented = true; };
  event.stopPropagation = () => { event.propagationStopped = true; };
  return event;
}

// Runs the listeners on target, then on each ancestor, then the document.
function dispatch(target, event) {
  event.target = target;
  const path = [];
  for (let current = target; current; current = current.parentNode) path.push(current);
  const document = target.ownerDocument || target;
  if (!path.includes(document)) path.push(document);
  for (const node of path) {
    const list = (node.listeners && node.listeners.get(event.type)) || [];
    event.currentTarget = node;
    for (const listener of list.slice()) listener.call(node, event);
    if (event.propagationStopped || event.bubbles === false) break;
  }
  return !event.defaultPrevented;
}

function escapeText(text) {
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// A node written out as HTML: attributes in the order they were set.
function serialize(node) {
  if (node.nodeType === 3) {
    return RAW_TEXT.has(String(node.parentNode.tagName).toLowerCase()) ? node.textContent : escapeText(node.textContent);
  }
  if (node.nodeType !== 1) return '';
  const tag = node.tagName.toLowerCase();
  const attrs = Array.from(node.attributes.entries())
    .map(([name, value]) => ' ' + name + '="' + escapeText(value).replace(/"/g, '&quot;') + '"').join('');
  if (VOID.has(tag)) return '<' + tag + attrs + '>';
  return '<' + tag + attrs + '>' + node.childNodes.map(serialize).join('') + '</' + tag + '>';
}

// Tokenizes well-formed HTML into the element tree under parent.
function parseInto(document, parent, html) {
  const stack = [parent];
  const re = /<!--[\s\S]*?-->|<\/([a-zA-Z][\w-]*)\s*>|<([a-zA-Z][\w-]*)((?:\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?)*)\s*(\/?)>|([^<]+)/g;
  let match;
  while ((match = re.exec(html))) {
    const top = stack[stack.length - 1];
    if (match[0].startsWith('<!--')) continue;
    if (match[1]) {
      const name = match[1].toUpperCase();
      for (let i = stack.length - 1; i > 0; i -= 1) {
        if (stack[i].tagName === name) {
          stack.length = i;
          break;
        }
      }
      continue;
    }
    if (match[2]) {
      const element = document.createElement(match[2]);
      const attrRe = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
      let attr;
      while ((attr = attrRe.exec(match[3] || ''))) {
        element.setAttribute(attr[1], decode(attr[2] ?? attr[3] ?? attr[4] ?? ''));
      }
      top.appendChild(element);
      const tag = match[2].toLowerCase();
      if (VOID.has(tag) || match[4]) continue;
      stack.push(element);
      if (RAW_TEXT.has(tag)) {
        const close = new RegExp('</' + tag + '\\s*>', 'gi');
        close.lastIndex = re.lastIndex;
        const end = close.exec(html)?.index ?? html.length;
        element.textContent = html.slice(re.lastIndex, end);
        re.lastIndex = end;
      }
      continue;
    }
    if (match[5]) top.appendChild(document.createTextNode(decode(match[5])));
  }
}

function createDocument(html, options) {
  const opts = options || {};
  const document = new Node(null, 9);
  document.ownerDocument = document;
  document.listeners = new Map();
  document.createElement = (tag) => new Element(document, tag);
  document.createElementNS = (_space, tag) => new Element(document, tag);
  document.createTextNode = (text) => new Text(document, text);
  document.documentElement = new Element(document, 'html');
  document.documentElement.setAttribute('lang', opts.lang || 'en');
  document.appendChild(document.documentElement);
  document.body = new Element(document, 'body');
  document.documentElement.appendChild(document.body);
  document.activeElement = document.body;
  document.addEventListener = Element.prototype.addEventListener;
  document.removeEventListener = Element.prototype.removeEventListener;
  document.dispatchEvent = (event) => dispatch(document, event);
  document.querySelectorAll = (selector) => Element.prototype.querySelectorAll.call(document, selector);
  document.querySelector = (selector) => document.querySelectorAll(selector)[0] || null;
  document.getElementById = (id) => document.querySelectorAll('#' + id)[0] || null;
  if (html) parseInto(document, document.body, html);
  return document;
}

module.exports = { createDocument, makeEvent, matches };
