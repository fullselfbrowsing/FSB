/*
 * FSB's own overlays in session playback.
 *
 * The recorder (content/page-recorder.js) writes the overlays FSB draws on a
 * page (the status pill, the glows, the trigger badge and the replay controls)
 * into its overlay events as a scene: layers that name their host's style,
 * CSS and markup by number, with each string sent once per document in defs.
 * This file turns a track's events into a timeline of scenes and paints the
 * scene at a playback time into the player's mirror, where FSB puts them on a
 * page: hosts on <html> after <body>, each with an open shadow root. The
 * mirror runs no script, and what is painted here is sanitized first, because
 * a page can write into FSB's open shadow roots.
 */
(function (root) {
  'use strict';

  var SCENE_VERSION = 1;
  var HOST_ATTR = 'data-fsb-replay-overlay';
  var CLOCK_ATTR = 'data-fsb-replay-clock';
  // Never drawn: anything that runs, loads, submits or plays.
  var DROP_ELEMENTS = new Set([
    'script', 'noscript', 'style', 'template', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet',
    'link', 'meta', 'base', 'form', 'audio', 'video', 'source', 'track', 'portal',
    'animate', 'animatemotion', 'animatetransform', 'set', 'discard'
  ]);
  var DROP_ATTRIBUTES = new Set(['srcdoc', 'srcset', 'action', 'formaction', 'ping', 'poster', 'background']);
  var URL_ATTRIBUTES = new Set(['href', 'src', 'xlink:href']);
  // A fragment or an inline image; nothing is fetched from anywhere.
  var SAFE_URL = /^\s*(#|data:image\/)/i;
  // FSB's overlay CSS loads nothing and escapes nothing.
  var UNSAFE_CSS = /url\(|image-set\(|@import|\\/i;

  var painted = new WeakMap(); // mirror document -> { frame, layers: Map key -> entry }

  function isLayer(layer) {
    return !!layer && ['key', 'z', 'host', 'css', 'html'].every(function (field) {
      return Number.isFinite(layer[field]);
    }) && (layer.clock === undefined || Number.isFinite(layer.clock));
  }

  /**
   * The scenes in a track's events: every string any scene sent, and one
   * frame per scene at its time from the track's first event.
   */
  function timeline(events, overlayType, firstT) {
    var defs = new Map();
    var frames = [];
    (Array.isArray(events) ? events : []).forEach(function (event) {
      var scene = event && event.type === overlayType && event.payload ? event.payload.fsb : null;
      if (!scene || scene.v !== SCENE_VERSION || !Array.isArray(scene.layers) || !Number.isFinite(event.t)) return;
      if (scene.defs && typeof scene.defs === 'object') {
        Object.keys(scene.defs).forEach(function (id) {
          if (typeof scene.defs[id] === 'string' && Number.isFinite(Number(id))) defs.set(Number(id), scene.defs[id]);
        });
      }
      frames.push({
        at: event.t - firstT,
        layers: scene.layers.filter(isLayer).sort(function (a, b) { return a.z - b.z || a.key - b.key; })
      });
    });
    frames.sort(function (a, b) { return a.at - b.at; });
    return { defs: defs, frames: frames };
  }

  /** The last frame at or before at, or null before the first one. */
  function frameAt(line, at) {
    var frames = line && line.frames;
    if (!frames || !frames.length || !Number.isFinite(at) || at < frames[0].at) return null;
    var lo = 0;
    var hi = frames.length - 1;
    while (lo < hi) {
      var mid = (lo + hi + 1) >> 1;
      if (frames[mid].at <= at) lo = mid;
      else hi = mid - 1;
    }
    return frames[lo];
  }

  /** M:SS, as the pill's timer shows it (ProgressOverlay._formatElapsed). */
  function elapsedText(ms) {
    var totalSeconds = Math.floor(Math.max(0, Number(ms) || 0) / 1000);
    var minutes = Math.floor(totalSeconds / 60);
    var seconds = totalSeconds % 60;
    return minutes + ':' + (seconds < 10 ? '0' : '') + seconds;
  }

  function safeCss(text) {
    return typeof text === 'string' && !UNSAFE_CSS.test(text) ? text : '';
  }

  function keepAttribute(name, value) {
    var key = String(name).toLowerCase();
    if (key.indexOf('on') === 0 || DROP_ATTRIBUTES.has(key)) return false;
    if (URL_ATTRIBUTES.has(key)) return SAFE_URL.test(value);
    if (key === 'style') return !UNSAFE_CSS.test(value);
    return true;
  }

  /** Strip what could run, load or leave the mirror from parsed markup, in place. */
  function sanitize(node) {
    Array.prototype.slice.call(node.childNodes || []).forEach(function (child) {
      if (child.nodeType === 3) return;
      if (child.nodeType !== 1 || DROP_ELEMENTS.has(String(child.localName || '').toLowerCase())) {
        node.removeChild(child);
        return;
      }
      Array.prototype.slice.call(child.attributes || []).forEach(function (attr) {
        if (!keepAttribute(attr.name, String(attr.value))) child.removeAttribute(attr.name);
      });
      sanitize(child);
    });
    return node;
  }

  function sameKind(a, b) {
    if (a.nodeType !== b.nodeType) return false;
    return a.nodeType !== 1 || (a.localName === b.localName && a.namespaceURI === b.namespaceURI);
  }

  function setAttribute(el, attr) {
    if (attr.namespaceURI) el.setAttributeNS(attr.namespaceURI, attr.name, attr.value);
    else el.setAttribute(attr.name, attr.value);
  }

  // Patch current to look like next, keeping current in the document so its
  // animations run on and changed styles transition as they did on the page.
  function patch(current, next) {
    if (current.nodeType !== 1) {
      if (current.data !== next.data) current.data = next.data;
      return;
    }
    var wanted = new Map();
    Array.prototype.forEach.call(next.attributes, function (attr) { wanted.set(attr.name, attr); });
    Array.prototype.slice.call(current.attributes).forEach(function (attr) {
      if (!wanted.has(attr.name)) current.removeAttribute(attr.name);
    });
    wanted.forEach(function (attr, name) {
      if (current.getAttribute(name) !== attr.value) setAttribute(current, attr);
    });
    morphChildren(current, Array.prototype.slice.call(next.childNodes), 0);
  }

  // FSB builds each overlay once and then changes it in place (the pill swaps
  // its status lines by flipping classes on the same two elements), so
  // children are matched by position.
  function morphChildren(parent, nodes, start) {
    var index = start;
    nodes.forEach(function (next) {
      var current = parent.childNodes[index];
      if (!current) parent.appendChild(next);
      else if (sameKind(current, next)) patch(current, next);
      else parent.replaceChild(next, current);
      index += 1;
    });
    while (parent.childNodes.length > index) parent.removeChild(parent.childNodes[index]);
  }

  function findClock(node) {
    var children = node.childNodes || [];
    for (var i = 0; i < children.length; i++) {
      var child = children[i];
      if (child.nodeType !== 1) continue;
      if (child.hasAttribute(CLOCK_ATTR)) return child;
      var inner = findClock(child);
      if (inner) return inner;
    }
    return null;
  }

  // Hosts stack in frame order after <body>. Only a host out of place moves:
  // moving one restarts its animations.
  function placeHosts(html, hosts) {
    var next = null;
    for (var i = hosts.length - 1; i >= 0; i--) {
      if (hosts[i].parentNode !== html || hosts[i].nextSibling !== next) html.insertBefore(hosts[i], next);
      next = hosts[i];
    }
  }

  function createEntry(doc) {
    var host = doc.createElement('div');
    host.setAttribute(HOST_ATTR, '');
    var shadow = host.attachShadow({ mode: 'open' });
    var style = doc.createElement('style');
    shadow.appendChild(style);
    return { host: host, shadow: shadow, style: style, hostId: null, cssId: null, htmlId: null, clockEl: null, clock: null };
  }

  function paintLayer(doc, entry, layer, defs) {
    if (entry.hostId !== layer.host) {
      var hostStyle = defs.get(layer.host);
      if (UNSAFE_CSS.test(hostStyle)) entry.host.removeAttribute('style');
      else entry.host.setAttribute('style', hostStyle);
      entry.hostId = layer.host;
    }
    if (entry.cssId !== layer.css) {
      entry.style.textContent = safeCss(defs.get(layer.css));
      entry.cssId = layer.css;
    }
    if (entry.htmlId !== layer.html) {
      var template = doc.createElement('template');
      template.innerHTML = defs.get(layer.html);
      var content = sanitize(template.content);
      morphChildren(entry.shadow, Array.prototype.slice.call(content.childNodes), 1);
      entry.htmlId = layer.html;
      entry.clockEl = findClock(entry.shadow);
    }
    entry.clock = Number.isFinite(layer.clock) ? layer.clock : null;
  }

  function paintFrame(doc, state, frame, defs) {
    var html = doc.documentElement;
    var keep = new Set();
    var hosts = [];
    (frame ? frame.layers : []).forEach(function (layer) {
      if (keep.has(layer.key)) return;
      if (![layer.host, layer.css, layer.html].every(function (id) { return typeof defs.get(id) === 'string'; })) return;
      var entry = state.layers.get(layer.key);
      if (!entry) {
        entry = createEntry(doc);
        state.layers.set(layer.key, entry);
      }
      paintLayer(doc, entry, layer, defs);
      keep.add(layer.key);
      hosts.push(entry.host);
    });
    state.layers.forEach(function (entry, key) {
      if (keep.has(key)) return;
      if (entry.host.parentNode) entry.host.parentNode.removeChild(entry.host);
      state.layers.delete(key);
    });
    placeHosts(html, hosts);
    state.frame = frame;
  }

  /**
   * Show frame (null for none) in the mirror document doc. now is the
   * recording time the pill's timer counts to. The markup is redone only when
   * the frame changes; the timer follows every call.
   */
  function paint(doc, frame, defs, now) {
    var html = doc && doc.documentElement;
    if (!html || !(defs instanceof Map)) return;
    var state = painted.get(doc);
    if (!state) {
      state = { frame: undefined, layers: new Map() };
      painted.set(doc, state);
    }
    var detached = false;
    state.layers.forEach(function (entry) { if (entry.host.parentNode !== html) detached = true; });
    if (state.frame !== frame || detached) paintFrame(doc, state, frame, defs);
    state.layers.forEach(function (entry) {
      if (!entry.clockEl || entry.clock === null || !Number.isFinite(now)) return;
      var text = elapsedText(now - entry.clock);
      if (entry.clockEl.textContent !== text) entry.clockEl.textContent = text;
    });
  }

  var api = {
    SCENE_VERSION: SCENE_VERSION,
    HOST_ATTR: HOST_ATTR,
    CLOCK_ATTR: CLOCK_ATTR,
    timeline: timeline,
    frameAt: frameAt,
    elapsedText: elapsedText,
    safeCss: safeCss,
    keepAttribute: keepAttribute,
    sanitize: sanitize,
    paint: paint
  };

  root.FsbRecordingPlayerOverlays = Object.freeze(api);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(globalThis);
