'use strict';

// Regression tests for #156 (autopilot acted through a disabled button) and
// what is left of #157 (the stuck detector, which left with the old loop).
// Run: node --test tests/autopilot-disabled-and-stuck.test.js

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { readWorkerSource } = require('./helpers/worker-source.js');

const background = readWorkerSource();
const accessibility = fs.readFileSync(path.join(__dirname, '../extension/content/accessibility.js'), 'utf8');

function sliceFunction(source, signature) {
  const start = source.indexOf(signature);
  assert(start >= 0, 'missing ' + signature);
  let depth = 0;
  for (let i = source.indexOf('{', start); i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) return source.slice(start, i + 1);
  }
  throw new Error('unterminated ' + signature);
}

// Minimal DOM-ish element: supports matches(':disabled'), closest(), attributes.
function el(tagName, opts = {}) {
  const node = {
    nodeType: 1, tagName, parentNode: null, attrs: opts.attrs || {},
    disabled: !!opts.disabled, innerText: opts.text || '',
    getAttribute(n) { return Object.prototype.hasOwnProperty.call(this.attrs, n) ? this.attrs[n] : null; },
    hasAttribute(n) { return Object.prototype.hasOwnProperty.call(this.attrs, n); },
    matches(sel) {
      return sel.split(',').map(s => s.trim()).some(s => {
        if (s === ':disabled') return ['BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'FIELDSET'].includes(this.tagName) && this.disabled;
        if (s === 'button:disabled') return this.tagName === 'BUTTON' && this.disabled;
        if (s === '[aria-disabled="true"]') return this.getAttribute('aria-disabled') === 'true';
        if (s === '[inert], [inert] *' || s === '[inert]') return this.hasAttribute('inert');
        if (s === '[inert] *') { let p = this.parentNode; while (p) { if (p.hasAttribute && p.hasAttribute('inert')) return true; p = p.parentNode; } return false; }
        return false;
      });
    },
    closest(sel) { let n = this; while (n && n.nodeType === 1) { if (n.matches(sel)) return n; n = n.parentNode; } return null; },
  };
  return node;
}
function child(parent, node) { node.parentNode = parent; return node; }

// --- #156: cdpClickAt disabled-target probe -------------------------------

const probeSource = sliceFunction(background, 'function fsbDisabledTargetProbe(');
function runProbe(hit) {
  return vm.runInNewContext(probeSource + '\nfsbDisabledTargetProbe(5, 5)', {
    document: { elementFromPoint: () => hit },
  });
}

test('#156 probe flags a natively disabled button', () => {
  const r = runProbe(el('BUTTON', { disabled: true, text: 'Place order' }));
  assert.equal(r.disabled, true);
  assert.equal(r.reason, 'native_disabled');
});

test('#156 probe flags aria-disabled button and its inner span', () => {
  const btn = el('BUTTON', { attrs: { 'aria-disabled': 'true' }, text: 'Place order' });
  const span = child(btn, el('SPAN', { text: 'Place order' }));
  assert.equal(runProbe(btn).reason, 'aria_disabled');
  assert.equal(runProbe(span).reason, 'aria_disabled');
});

test('#156 probe flags inner span of a natively disabled button', () => {
  const btn = el('BUTTON', { disabled: true });
  assert.equal(runProbe(child(btn, el('SPAN'))).reason, 'native_disabled');
});

test('#156 probe passes an enabled control in the first legend of a disabled fieldset', () => {
  // The browser exempts first-legend controls from fieldset disabling, so the
  // control itself does not match :disabled while the fieldset does.
  const fieldset = el('FIELDSET', { disabled: true });
  const legend = child(fieldset, el('LEGEND'));
  const toggle = child(legend, el('INPUT'));
  assert.equal(runProbe(toggle).disabled, false);
  assert.equal(runProbe(child(legend, el('SPAN'))).disabled, false);
  // A control the fieldset does disable reports itself as :disabled.
  assert.equal(runProbe(child(fieldset, el('BUTTON', { disabled: true }))).reason, 'native_disabled');
});

test('#156 probe passes enabled targets and empty hits', () => {
  assert.equal(runProbe(child(el('DIV'), el('BUTTON'))).disabled, false);
  assert.equal(runProbe(null).disabled, false);
});

test('#156 cdpClickAt probes before dispatching the trusted press', () => {
  const block = background.slice(background.indexOf("case 'cdpClickAt': {"), background.indexOf("case 'cdpClickAndHold': {"));
  const probeAt = block.indexOf('fsbDisabledTargetProbe');
  const refuseAt = block.indexOf("code: 'TARGET_DISABLED'");
  const pressAt = block.indexOf("type: 'mousePressed'");
  assert(probeAt > 0 && refuseAt > probeAt && pressAt > refuseAt, 'probe -> refuse -> press order');
  assert.match(block.slice(refuseAt - 400, refuseAt), /success: false/);
});

// --- #156: content readiness checks ---------------------------------------

const enabledSource = sliceFunction(accessibility, 'function checkElementEnabled(');
const checkElementEnabled = vm.runInNewContext(enabledSource + '\ncheckElementEnabled', {});

test('#156 checkElementEnabled rejects a child of a disabled button', () => {
  const btn = el('BUTTON', { disabled: true });
  const r = checkElementEnabled(child(btn, el('SPAN')));
  assert.equal(r.passed, false);
  assert.match(r.reason, /Ancestor button is disabled/);
});

test('#156 checkElementEnabled still passes an enabled button child', () => {
  assert.equal(checkElementEnabled(child(el('BUTTON'), el('SPAN'))).passed, true);
});

test('#156 quick readiness fast path considers disabled ancestors', () => {
  const quick = sliceFunction(accessibility, 'function performQuickReadinessCheck(');
  assert.match(quick, /closest\('button:disabled, \[aria-disabled="true"\]'\)/);
  assert.match(quick, /&& !disabledAncestor/);
});

// --- #157 ---------------------------------------------------------------------
// The stuck detector these tests drove left with the old loop (ai/agent-loop.js).
// The new loop has no stuck stops; tests/agent-loop-pi-e2e.test.js covers its notes.
// What stays is the scroll position report the CDP wheel tool still makes.

test('#157 the scroll_at tool asks cdpScrollAt for the position; other CDP tools do not', async () => {
  const { executeTool } = require('../extension/ai/tool-executor.js');
  const calls = [];
  const position = { url: 'https://maps.example/@40.7,-74.0,12z', scrollX: 0, scrollY: 0, containerTop: null, containerLeft: null };
  const cdpHandler = async (verb, params) => {
    calls.push({ verb, params });
    return verb === 'cdpScrollAt' ? { success: true, method: 'cdp_direct', position } : { success: true, method: 'cdp_direct' };
  };

  const scrolled = await executeTool('scroll_at', { x: 10, y: 20, deltaY: 120 }, 7, { cdpHandler });
  assert.equal(calls[0].verb, 'cdpScrollAt');
  assert.equal(calls[0].params.reportPosition, true);
  assert.equal(calls[0].params.deltaY, 120);
  assert.deepEqual(scrolled.result.position, position, 'the position reaches the tool result');

  await executeTool('click_at', { x: 10, y: 20 }, 7, { cdpHandler });
  assert.equal(calls[1].verb, 'cdpClickAt');
  assert.equal(calls[1].params.reportPosition, undefined);
});

test('#157 cdpScrollAt reads the position after the tick, only when asked', () => {
  const start = background.indexOf("case 'cdpScrollAt': {");
  const block = background.slice(start, background.indexOf("case '", start + 1));
  const wheelAt = block.indexOf("type: 'mouseWheel'");
  const gateAt = block.indexOf('params.reportPosition === true');
  const probeAt = block.indexOf('fsbWheelPositionProbe');
  const detachAt = block.indexOf('.detach({ tabId })', probeAt);
  assert(wheelAt > 0 && gateAt > wheelAt && probeAt > gateAt && detachAt > probeAt, 'wheel -> gate -> probe -> detach order');
  // Remote control, which drove cdpScrollAt without the probe, left with the
  // Live Dashboard (extension/ws/ws-client.js is gone).
  assert.equal(fs.existsSync(path.join(__dirname, '../extension/ws/ws-client.js')), false);
});
