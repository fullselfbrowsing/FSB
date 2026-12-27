import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  compactChangeReport,
  compactResult,
  compactResultObject,
  compactResultText,
  expandChangeReport,
  expandResultObject,
  restoresReport,
} from '../src/compact/results.js';

// Compact results say only what changed, and decode with the defaults the
// compact instructions state to exactly what was sent.

const PAGE = 'https://shop.example.com/products/42';

function report(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    url: { before: PAGE, after: PAGE, changed: false },
    title_changed: false,
    dialogs_opened: [],
    nodes_added: [],
    nodes_removed: [],
    attrs_changed: [],
    inputs_changed: {},
    focus_shift: null,
    mutation_count: 0,
    settle_ms: 0,
    truncated: false,
    ...overrides,
  };
}

// The shape a click returns on its main path, as in tests/mcp-compact-result-json.test.js.
const CLICK = {
  success: true,
  tool: 'click',
  clicked: '#add-to-cart',
  hadEffect: true,
  tabId: 7,
  ownershipToken: '3f1c2b7a-token',
  change_report: report({
    nodes_added: [{ tag: 'div', text: 'Added to your cart', selector: 'div.toast' }],
    attrs_changed: [{ selector: '#cart-count', attr: 'data-count', before: '0', after: '1' }],
    mutation_count: 4,
    settle_ms: 180,
  }),
};

describe('compact results', () => {
  test('a report that says nothing is {}, and decodes back', () => {
    const empty = report();
    assert.deepEqual(compactChangeReport(empty), {});
    assert.equal(restoresReport(expandChangeReport({}, PAGE), empty), true);
    // Decoding adds only fields the sender left out, at their empty values.
    assert.deepEqual(expandChangeReport({}, PAGE), { ...empty, cross_origin: false, keyboard_changed: false, scroll: null });
  });

  test('a changed url keeps before and after, and decodes back without the page address', () => {
    const moved = report({ url: { before: PAGE, after: `${PAGE}/cart`, changed: true }, title_changed: true, settle_ms: 240 });
    const compact = compactChangeReport(moved);
    assert.deepEqual(compact, { url: { before: PAGE, after: `${PAGE}/cart` }, title_changed: true, settle_ms: 240 });
    assert.equal(restoresReport(expandChangeReport(compact), moved), true);
  });

  test('a phone\'s report, with its own fields, shrinks the same way', () => {
    const phone = {
      url: { before: PAGE, after: `${PAGE}/cart`, changed: true },
      title_changed: false,
      dialogs_opened: [],
      nodes_added: [],
      nodes_removed: [],
      attrs_changed: [],
      inputs_changed: {},
      focus_shift: null,
      truncated: false,
      cross_origin: false,
      keyboard_changed: true,
      scroll: null,
    };
    const compact = compactChangeReport(phone);
    assert.deepEqual(compact, { url: { before: PAGE, after: `${PAGE}/cart` }, keyboard_changed: true });
    assert.equal(restoresReport(expandChangeReport(compact), phone), true);
  });

  test('fields outside the defaults, such as partial and cross_origin, are kept', () => {
    const opened = report({ url: { before: null, after: PAGE, changed: true }, partial: true });
    assert.deepEqual(compactChangeReport(opened), { url: { before: null, after: PAGE }, partial: true });
    const crossOrigin = report({ cross_origin: true, url: { before: PAGE, after: 'https://other.example/', changed: true } });
    assert.equal((compactChangeReport(crossOrigin) as Record<string, unknown>).cross_origin, true);
  });

  test('a report that would not decode to itself is left as it is', () => {
    const noUrl = report();
    delete noUrl.url;
    assert.equal(compactChangeReport(noUrl), noUrl);
    const oddDefault = report({ scroll: { before: 0, after: 0 }, mutation_count: null });
    assert.deepEqual(compactChangeReport(oddDefault), { scroll: { before: 0, after: 0 }, mutation_count: null });
    assert.equal(restoresReport({ ...report(), extra: 1 }, report()), false);
    const oddUrl = report({ url: { before: PAGE, after: PAGE, changed: true } });
    assert.deepEqual((compactChangeReport(oddUrl) as Record<string, unknown>).url, { before: PAGE, after: PAGE, changed: true });
    assert.equal(compactChangeReport('not a report'), 'not a report');
  });

  test('tool is dropped when it is the operation, ownershipToken always', () => {
    const compact = compactResultObject(CLICK, 'click');
    assert.equal(Object.hasOwn(compact, 'tool'), false);
    assert.equal(Object.hasOwn(compact, 'ownershipToken'), false);
    assert.equal(compactResultObject({ success: true, tool: 'clickElement' }, 'click').tool, 'clickElement');
    const { ownershipToken: _token, change_report: sentReport, ...rest } = CLICK;
    const { change_report: decodedReport, ...decodedRest } = expandResultObject(compact, { tool: 'click', pageUrl: PAGE });
    assert.deepEqual(decodedRest, rest);
    assert.equal(restoresReport(decodedReport, sentReport), true);
  });

  test('text that is not a JSON object or list passes through; JSON loses its indentation', () => {
    const error = 'Detected: Element lookup\nWhy: element not found\nNext action: Take a fresh snapshot.';
    assert.equal(compactResultText(error, 'click'), error);
    assert.equal(compactResultText('"a JSON string"', 'click'), '"a JSON string"');
    assert.equal(compactResultText('{not json', 'click'), '{not json');
    assert.equal(compactResultText(JSON.stringify({ success: true, rows: [1, 2] }, null, 2), 'read_sheet'), '{"success":true,"rows":[1,2]}');
    assert.equal(compactResultText('[\n  1,\n  2\n]', 'list'), '[1,2]');
  });

  test('images and other items pass through untouched', () => {
    const image = { type: 'image' as const, data: 'iVBORw0KGgo=', mimeType: 'image/png' };
    const result = compactResult({ content: [{ type: 'text', text: JSON.stringify({ success: true, tool: 'capture_screenshot' }) }, image] }, 'capture_screenshot');
    assert.deepEqual(result.content, [{ type: 'text', text: '{"success":true}' }, image]);
    assert.deepEqual(compactResult({ content: [], isError: true }, 'click'), { content: [], isError: true });
  });

  test('a click result is much smaller', () => {
    const full = JSON.stringify(CLICK);
    const compact = compactResultText(full, 'click');
    assert.ok(compact.length < full.length * 0.75, `${full.length} -> ${compact.length}`);
  });
});
