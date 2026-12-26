'use strict';

/**
 * Frames (#223), behind the stored flag fsbMcpFrames.
 *
 * The background finds a tab's frames, puts FSB's content scripts into one
 * the first time it is read, and talks to it by its frame id. A ref inside a
 * frame carries that id (f12e7), so an action finds its frame with nothing
 * remembered. This suite runs the background half against a fake Chrome with
 * a tree of frames:
 *   - how a frame ref is read, and which calls are refused;
 *   - which frames of a parent are found, and at which place;
 *   - one message to a frame: scripts put in for a read, never for an action;
 *   - the outline with each frame's lines under its own line, and its limits;
 *   - read_page's text from frames;
 *   - an action inside a frame, and what a lost answer is taken to mean;
 *   - get_page_snapshot with the flag on and off.
 *
 * The page half (the frame line, a frame's own outline) runs in Chrome in
 * tests/snapshot-refs.test.mjs.
 *
 * Run: node tests/mcp-frames.test.js
 */

const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');

const FILES = ['content/utils.js', 'content/messaging.js'];
const NO_RECEIVER = 'Could not establish connection. Receiving end does not exist.';
const CHANNEL_CLOSED = 'A listener indicated an asynchronous response by returning true, but the message channel closed before a response was received';

// A tab's frames. Each: { frameId, parentFrameId, url, index, width, height,
// scripts (FSB's content scripts are in), locked (no script may enter),
// documentId, answer(message) }.
let tab = null;
function setTab(frames) {
  tab = {
    frames: new Map(frames.map((frame) => [frame.frameId, { width: 400, height: 200, scripts: false, documentId: `doc-${frame.frameId}`, ...frame }])),
    sent: [],
    injected: [],
    probes: []
  };
  return tab;
}

global.CONTENT_SCRIPT_FILES = FILES;
global.chrome = {
  runtime: { id: 'frames-test', getURL: (rel) => `chrome-extension://frames-test/${rel || ''}` },
  tabs: {
    async get(tabId) { return { id: tabId, url: 'https://shop.example/checkout', title: 'Checkout', status: 'complete' }; },
    async query() { return []; },
    async sendMessage(tabId, message, options) {
      const frame = tab.frames.get(options.frameId);
      tab.sent.push({ tabId, frameId: options.frameId, message });
      if (!frame || !frame.scripts) throw new Error(NO_RECEIVER);
      return frame.answer(message, frame);
    }
  },
  webNavigation: {
    async getAllFrames() {
      if (tab.allFrames) return tab.allFrames();
      return [...tab.frames.values()].map((frame) => ({
        frameId: frame.frameId, parentFrameId: frame.parentFrameId, url: frame.url, errorOccurred: frame.errorOccurred === true
      }));
    },
    async getFrame({ frameId }) {
      const frame = tab.frames.get(frameId);
      return frame ? { url: frame.url, documentId: frame.documentId, parentFrameId: frame.parentFrameId } : null;
    }
  },
  scripting: {
    async executeScript(details) {
      const ids = details.target.frameIds;
      if (details.files) {
        tab.injected.push({ ids, files: details.files, world: details.world });
        for (const id of ids) {
          const frame = tab.frames.get(id);
          if (!frame) throw new Error(`No frame with id ${id} in tab ${details.target.tabId}.`);
          if (frame.locked) throw new Error('Cannot access contents of the page.');
          frame.scripts = true;
        }
        return ids.map((frameId) => ({ frameId, result: null }));
      }
      tab.probes.push(ids);
      return ids.map((id) => {
        const frame = tab.frames.get(id);
        if (!frame || frame.locked) throw new Error('Cannot access contents of the page.');
        return { frameId: id, result: { index: frame.index, width: frame.width, height: frame.height } };
      });
    }
  },
  storage: {
    local: { async get() { return {}; }, async set() {}, async remove() {} },
    session: { async get() { return {}; }, async set() {}, async remove() {} },
    onChanged: { addListener() {} }
  }
};
global.automationLogger = { debug() {}, info() {}, warn() {}, error() {}, logActionExecution() {} };
global.resolveAgentTabOrError = async () => ({ success: true, tabId: 7, ownershipToken: null, skipGate: true });
const dispatcher = require(path.join(__dirname, '..', 'extension', 'ws', 'mcp-tool-dispatcher.js'));

const TOP = { frameId: 0, parentFrameId: -1, url: 'https://shop.example/checkout', scripts: true };

// A frame's own outline, as content/dom-analysis.js buildOutline answers a
// call with asFrame and a refPrefix.
function outlineOf(lines, extra = {}) {
  const count = lines.filter((line) => /\[f?\d*e\d+\]/.test(line)).length;
  return { success: true, outline: lines.join('\n'), elementCount: count, totalElements: count, truncated: false, ...extra };
}

test('a frame ref names a frame and an element in it', () => {
  assert.deepEqual(dispatcher.fsbParseFrameRef('f12e7'), { frameId: 12, ref: 'e7' });
  assert.deepEqual(dispatcher.fsbParseFrameRef(' F12E7 '), { frameId: 12, ref: 'e7' });
  assert.deepEqual(dispatcher.fsbParseFrameRef('f12'), { frameId: 12, ref: null });
  for (const other of ['e7', '#f12e7', 'f12e', 'fe7', 'f12e7x', 'f12 e7', 'form', '', 12, null, undefined, {}]) {
    assert.equal(dispatcher.fsbParseFrameRef(other), null, `${JSON.stringify(other)} is not a frame ref`);
  }
});

test('the frames inside a frame, each with its place among them', async () => {
  setTab([
    TOP,
    { frameId: 12, parentFrameId: 0, url: 'https://pay.example/card', index: 1, width: 420, height: 220 },
    { frameId: 13, parentFrameId: 0, url: 'https://ads.example/pixel', index: 0, width: 1, height: 1 },
    { frameId: 14, parentFrameId: 12, url: 'https://pay.example/receipt', index: 0 },
    { frameId: 15, parentFrameId: 0, url: 'https://gone.example/', index: 2, errorOccurred: true }
  ]);
  const children = await dispatcher.fsbChildFrames(7, 0);
  assert.deepEqual(children, [
    { frameId: 12, url: 'https://pay.example/card', index: 1, width: 420, height: 220, reachable: true },
    { frameId: 13, url: 'https://ads.example/pixel', index: 0, width: 1, height: 1, reachable: true }
  ]);
  assert.deepEqual(tab.probes, [[12, 13]], 'one script call asks every child');
  assert.deepEqual((await dispatcher.fsbChildFrames(7, 12)).map((frame) => frame.frameId), [14]);
  assert.deepEqual(await dispatcher.fsbChildFrames(7, 14), [], 'a frame with none');
});

test('a frame no script may enter does not hide the others', async () => {
  setTab([
    TOP,
    { frameId: 12, parentFrameId: 0, url: 'https://pay.example/card', index: 0 },
    { frameId: 13, parentFrameId: 0, url: 'chrome-extension://other/frame.html', index: 1, locked: true }
  ]);
  const children = await dispatcher.fsbChildFrames(7, 0);
  assert.deepEqual(tab.probes, [[12, 13], [12], [13]], 'asked together, then each alone');
  assert.deepEqual(children.map((frame) => [frame.frameId, frame.index, frame.reachable]), [[12, 0, true], [13, -1, false]]);
});

test('no frames are found where the browser cannot list them', async () => {
  setTab([TOP, { frameId: 12, parentFrameId: 0, url: 'https://pay.example/card', index: 0 }]);
  const webNavigation = chrome.webNavigation;
  chrome.webNavigation = undefined;
  try {
    assert.deepEqual(await dispatcher.fsbChildFrames(7, 0), []);
  } finally {
    chrome.webNavigation = webNavigation;
  }
  tab.allFrames = async () => { throw new Error('No tab with id: 7.'); };
  assert.deepEqual(await dispatcher.fsbChildFrames(7, 0), []);
});

test('a message goes to the frame by its id and says it is for a frame', async () => {
  setTab([TOP, { frameId: 12, parentFrameId: 0, url: 'https://pay.example/card', index: 0, scripts: true, answer: () => ({ success: true, text: 'inside' }) }]);
  const answer = await dispatcher.fsbSendToFrame(7, 12, { action: 'readPage' });
  assert.deepEqual(answer, { success: true, text: 'inside' });
  assert.deepEqual(tab.sent, [{ tabId: 7, frameId: 12, message: { action: 'readPage', _fsbFrame: true } }]);
  assert.deepEqual(tab.injected, [], 'a frame that has the scripts gets none');
});

test('a read puts the content scripts into a frame that has none, once', async () => {
  setTab([TOP, { frameId: 12, parentFrameId: 0, url: 'https://pay.example/card', index: 0, answer: () => ({ success: true, text: 'inside' }) }]);
  const answer = await dispatcher.fsbSendToFrame(7, 12, { action: 'readPage' });
  assert.equal(answer.text, 'inside');
  assert.deepEqual(tab.injected, [{ ids: [12], files: FILES, world: 'ISOLATED' }]);
  assert.equal(tab.sent.length, 2, 'asked, given the scripts, asked again');
  await dispatcher.fsbSendToFrame(7, 12, { action: 'readPage' });
  assert.equal(tab.injected.length, 1, 'the second read finds them there');
});

test('an action is sent once and never to a frame without the scripts', async () => {
  setTab([TOP, { frameId: 12, parentFrameId: 0, url: 'https://pay.example/card', index: 0, answer: () => ({ success: true }) }]);
  const answer = await dispatcher.fsbSendToFrame(7, 12, { action: 'executeAction' }, { inject: false });
  assert.equal(answer.success, false);
  assert.equal(answer.errorCode, 'FRAME_GONE');
  assert.match(answer.error, /loaded another document since the outline/);
  assert.match(answer.recoveryHint, /Take a new outline/);
  assert.equal('mayHaveRun' in answer, false, 'nothing in the frame took the message');
  assert.equal(tab.sent.length, 1);
  assert.deepEqual(tab.injected, []);
});

test('what a frame that cannot be reached answers', async () => {
  // Gone before the scripts could be put in.
  setTab([TOP]);
  let answer = await dispatcher.fsbSendToFrame(7, 99, { action: 'readPage' });
  assert.equal(answer.errorCode, 'FRAME_GONE');
  assert.equal(answer.error, 'This frame is no longer on the page.');
  assert.equal('mayHaveRun' in answer, false);

  // No script may enter it.
  setTab([TOP, { frameId: 13, parentFrameId: 0, url: 'chrome-extension://other/frame.html', index: 0, locked: true }]);
  answer = await dispatcher.fsbSendToFrame(7, 13, { action: 'readPage' });
  assert.equal(answer.errorCode, 'FRAME_UNREACHABLE');
  assert.match(answer.error, /FSB cannot run in this frame: Cannot access contents of the page\./);

  // The scripts went in and nothing listens.
  setTab([TOP, { frameId: 12, parentFrameId: 0, url: 'https://pay.example/card', index: 0, answer: () => { throw new Error(NO_RECEIVER); } }]);
  answer = await dispatcher.fsbSendToFrame(7, 12, { action: 'readPage' });
  assert.equal(answer.errorCode, 'FRAME_UNREACHABLE');
  assert.equal(tab.sent.length, 2);

  // The scripts are there and say nothing.
  setTab([TOP, { frameId: 12, parentFrameId: 0, url: 'https://pay.example/card', index: 0, scripts: true, answer: () => undefined }]);
  answer = await dispatcher.fsbSendToFrame(7, 12, { action: 'readPage' });
  assert.equal(answer.errorCode, 'FRAME_UNRESPONSIVE');
  setTab([TOP, { frameId: 12, parentFrameId: 0, url: 'https://pay.example/card', index: 0, scripts: true, answer: () => undefined }]);
  answer = await dispatcher.fsbSendToFrame(7, 12, { action: 'executeAction' }, { inject: false });
  assert.equal(answer.errorCode, 'FRAME_UNRESPONSIVE');
  assert.equal(answer.mayHaveRun, true, 'an action that got no answer may have run');
  assert.deepEqual(tab.injected, []);

  // The browser has no way to put scripts in.
  setTab([TOP, { frameId: 12, parentFrameId: 0, url: 'https://pay.example/card', index: 0, answer: () => ({ success: true }) }]);
  global.CONTENT_SCRIPT_FILES = undefined;
  try {
    answer = await dispatcher.fsbSendToFrame(7, 12, { action: 'readPage' });
  } finally {
    global.CONTENT_SCRIPT_FILES = FILES;
  }
  assert.equal(answer.errorCode, 'FRAME_UNREACHABLE');
  assert.deepEqual(tab.injected, []);
});

test('a frame that leaves or stalls with the message in hand may have run it', async () => {
  setTab([TOP, { frameId: 12, parentFrameId: 0, url: 'https://pay.example/card', index: 0, scripts: true, answer: () => { throw new Error(CHANNEL_CLOSED); } }]);
  let answer = await dispatcher.fsbSendToFrame(7, 12, { action: 'executeAction' }, { inject: false });
  assert.equal(answer.errorCode, 'FRAME_GONE');
  assert.equal(answer.mayHaveRun, true);
  assert.match(answer.error, /The frame left before it answered/);
  assert.equal(tab.sent.length, 1, 'not sent again');

  setTab([TOP, { frameId: 12, parentFrameId: 0, url: 'https://pay.example/card', index: 0, scripts: true, answer: () => new Promise(() => {}) }]);
  const startedAt = Date.now();
  answer = await dispatcher.fsbSendToFrame(7, 12, { action: 'executeAction' }, { inject: false, waitMs: 30 });
  assert.equal(answer.errorCode, 'FRAME_UNRESPONSIVE');
  assert.equal(answer.mayHaveRun, true);
  assert.ok(Date.now() - startedAt < 500, 'bounded by waitMs');
});

// ---- the outline ----------------------------------------------------------

const PAGE = () => ({
  success: true,
  outline: [
    '# Checkout',
    '> URL: https://shop.example/checkout',
    '## Order',
    '- button "Before" [e1]',
    '- frame "Card details" [frame:0]',
    '- button "After" [e2]'
  ].join('\n'),
  elementCount: 2,
  totalElements: 2,
  truncated: false,
  frames: [{ index: 0, name: 'Card details', placed: true }]
});

function cardFrame(extra = {}) {
  return {
    frameId: 12, parentFrameId: 0, url: 'https://pay.example/card', index: 0,
    answer: (message) => {
      tab.asked = tab.asked || [];
      tab.asked.push(message);
      return outlineOf(['### Card details', '- textbox "Card number" [f12e1]', '- frame "Receipt" [frame:0]', '- button "Pay" [f12e2]'],
        { frames: [{ index: 0, name: 'Receipt', placed: true }] });
    },
    ...extra
  };
}
const receiptFrame = (extra = {}) => ({
  frameId: 14, parentFrameId: 12, url: 'https://pay.example/receipt', index: 0,
  answer: () => outlineOf(['- button "Print" [f14e1]']),
  ...extra
});

test('each frame\'s outline goes under its line, with refs that name the frame', async () => {
  setTab([TOP, cardFrame(), receiptFrame()]);
  const result = await dispatcher.fsbOutlineWithFrames(7, PAGE(), { maxItems: 80 });
  assert.equal(result.outline, [
    '# Checkout',
    '> URL: https://shop.example/checkout',
    '## Order',
    '- button "Before" [e1]',
    '- frame "Card details" [f12]',
    '  ### Card details',
    '  - textbox "Card number" [f12e1]',
    '  - frame "Receipt" [f14]',
    '    - button "Print" [f14e1]',
    '  - button "Pay" [f12e2]',
    '- button "After" [e2]'
  ].join('\n'));
  assert.equal(result.elementCount, 5);
  assert.equal(result.totalElements, 5);
  assert.equal(result.truncated, false);
  assert.equal(result.framesRead, 2);
  assert.equal('framesSkipped' in result, false);
  // What a frame is asked: its own outline, with its prefix, and its frames.
  assert.deepEqual(tab.asked[0], {
    action: 'getOutline',
    options: { asFrame: true, refPrefix: 'f12', frames: true, maxItems: 40 },
    _fsbFrame: true
  });
});

test('a frame is asked for what the caller asked of the page', async () => {
  setTab([TOP, cardFrame(), receiptFrame()]);
  await dispatcher.fsbOutlineWithFrames(7, PAGE(), { maxItems: 12, links: true, scope: 'all', within: 'e4' });
  assert.deepEqual(tab.asked[0].options, { asFrame: true, refPrefix: 'f12', frames: true, maxItems: 12, links: true },
    'a smaller limit and links pass on; scope and within are the page\'s own');
  setTab([TOP, cardFrame(), receiptFrame()]);
  await dispatcher.fsbOutlineWithFrames(7, PAGE(), { maxItems: 200, find: 'pay', diff: false });
  assert.deepEqual(tab.asked[0].options, { asFrame: true, refPrefix: 'f12', frames: true, maxItems: 40, find: 'pay' },
    'a frame lists 40 elements at most');
});

test('a frame that cannot be read keeps its line and is counted', async () => {
  // No frame of the tab is at the place the page named.
  setTab([TOP, cardFrame({ index: 3 })]);
  let result = await dispatcher.fsbOutlineWithFrames(7, PAGE(), {});
  assert.match(result.outline, /^- frame "Card details" \(not read\)$/m);
  assert.equal(result.outline.includes('[frame:'), false);
  assert.equal(result.framesRead, 0);
  assert.deepEqual(result.framesSkipped, { count: 1 });
  assert.equal(result.elementCount, 2);

  // No script may enter it.
  setTab([TOP, cardFrame({ locked: true })]);
  result = await dispatcher.fsbOutlineWithFrames(7, PAGE(), {});
  assert.match(result.outline, /^- frame "Card details" \(not read\)$/m);
  assert.deepEqual(result.framesSkipped, { count: 1 });

  // Its script answers with an error.
  setTab([TOP, cardFrame({ answer: () => ({ success: false, error: 'boom' }) })]);
  result = await dispatcher.fsbOutlineWithFrames(7, PAGE(), {});
  assert.match(result.outline, /^- frame "Card details" \(not read\)$/m);

  // A frame without a name, and one the page could not place among its
  // window's frames and marked itself.
  setTab([TOP]);
  result = await dispatcher.fsbOutlineWithFrames(7, {
    ...PAGE(),
    outline: '- frame [frame:0]\n- frame "Map" (not read)\n- link "frame (not read)" [e4]',
    frames: [{ index: 0, name: '', placed: true }]
  }, {});
  assert.equal(result.outline, '- frame (not read)\n- frame "Map" (not read)\n- link "frame (not read)" [e4]');
  assert.deepEqual(result.framesSkipped, { count: 2 });
});

test('eight frames are read, the ninth is not', async () => {
  const frames = [];
  const lines = [];
  const named = [];
  for (let i = 0; i < 10; i++) {
    frames.push({
      frameId: 20 + i, parentFrameId: 0, url: `https://w${i}.example/`, index: i,
      answer: () => outlineOf([`- button "Go ${i}" [f${20 + i}e1]`])
    });
    lines.push(`- frame "Widget ${i}" [frame:${i}]`);
    named.push({ index: i, name: `Widget ${i}`, placed: true });
  }
  setTab([TOP, ...frames]);
  const result = await dispatcher.fsbOutlineWithFrames(7, { success: true, outline: lines.join('\n'), elementCount: 0, totalElements: 0, frames: named }, {});
  assert.equal(result.framesRead, 8);
  assert.deepEqual(result.framesSkipped, { count: 2 });
  assert.match(result.outline, /- frame "Widget 7" \[f27\]\n  - button "Go 7" \[f27e1\]/);
  assert.match(result.outline, /^- frame "Widget 8" \(not read\)$/m);
  assert.match(result.outline, /^- frame "Widget 9" \(not read\)$/m);
  assert.equal(result.elementCount, 8);
});

test('frames are read three deep', async () => {
  const nested = (frameId, parentFrameId, inner) => ({
    frameId, parentFrameId, url: `https://d${frameId}.example/`, index: 0,
    answer: () => outlineOf([`- button "In ${frameId}" [f${frameId}e1]`, ...(inner ? ['- frame "Deeper" [frame:0]'] : [])],
      inner ? { frames: [{ index: 0, name: 'Deeper', placed: true }] } : {})
  });
  setTab([TOP, nested(31, 0, true), nested(32, 31, true), nested(33, 32, true), nested(34, 33, false)]);
  const result = await dispatcher.fsbOutlineWithFrames(7, {
    success: true, outline: '- frame "Deeper" [frame:0]', elementCount: 0, totalElements: 0, frames: [{ index: 0, name: 'Deeper', placed: true }]
  }, {});
  assert.equal(result.outline, [
    '- frame "Deeper" [f31]',
    '  - button "In 31" [f31e1]',
    '  - frame "Deeper" [f32]',
    '    - button "In 32" [f32e1]',
    '    - frame "Deeper" [f33]',
    '      - button "In 33" [f33e1]',
    '      - frame "Deeper" (not read)'
  ].join('\n'));
  assert.equal(result.framesRead, 3);
  assert.deepEqual(result.framesSkipped, { count: 1 });
  assert.equal(tab.sent.some((entry) => entry.frameId === 34), false, 'the fourth is not asked');
});

test('find lists the matches inside frames under the frame they are in', async () => {
  const found = (lines, frames) => outlineOf(lines, frames ? { frames, mode: 'find' } : { mode: 'find' });
  setTab([
    TOP,
    cardFrame({ answer: () => found(['> Nothing on the page matches "print".'], [{ index: 0, name: 'Receipt', placed: false }]) }),
    receiptFrame({ answer: () => found(['- button "Print" [f14e1]']) })
  ]);
  const page = {
    success: true, mode: 'find', elementCount: 0, totalElements: 0,
    outline: '# Checkout\n> URL: https://shop.example/checkout\n> Nothing on the page matches "print".',
    frames: [{ index: 0, name: 'Card details', placed: false }]
  };
  const result = await dispatcher.fsbOutlineWithFrames(7, page, { find: 'print' });
  assert.equal(result.outline, [
    '# Checkout',
    '> URL: https://shop.example/checkout',
    '- frame "Card details" [f12]',
    '  - frame "Receipt" [f14]',
    '    - button "Print" [f14e1]'
  ].join('\n'), 'the page\'s "nothing matches" is no longer true and is dropped');
  assert.equal(result.elementCount, 1);
  assert.equal(result.framesRead, 2);

  // Nothing anywhere: the page's sentence stands, and no frame is listed.
  setTab([
    TOP,
    cardFrame({ answer: () => found(['> Nothing on the page matches "zebra".']) })
  ]);
  const none = await dispatcher.fsbOutlineWithFrames(7, { ...page, outline: page.outline.replace('print', 'zebra') }, { find: 'zebra' });
  assert.equal(none.outline, '# Checkout\n> URL: https://shop.example/checkout\n> Nothing on the page matches "zebra".');
  assert.equal(none.elementCount, 0);

  // The page has a match of its own: its lines stay, the frame's follow.
  setTab([TOP, cardFrame({ answer: () => found(['- button "Pay" [f12e2]']) })]);
  const both = await dispatcher.fsbOutlineWithFrames(7, {
    ...page, elementCount: 1, totalElements: 1, outline: '# Checkout\n- link "Pay later" [e9]'
  }, { find: 'pay' });
  assert.equal(both.outline, '# Checkout\n- link "Pay later" [e9]\n- frame "Card details" [f12]\n  - button "Pay" [f12e2]');
  assert.equal(both.elementCount, 2);
});

test('diff lists what changed inside a frame', async () => {
  setTab([TOP, cardFrame({ answer: (message) => {
    assert.equal(message.options.diff, true);
    return outlineOf(['~ textbox "Card number" [f12e1] = "4242"', '+ button "Pay now" [f12e3]', '- link "Use another card" [f12e4]'], { mode: 'diff' });
  } })]);
  const page = {
    success: true, mode: 'diff', elementCount: 0, totalElements: 0,
    outline: '# Checkout\n> No element changed since the last outline.',
    frames: [{ index: 0, name: 'Card details', placed: false }]
  };
  const result = await dispatcher.fsbOutlineWithFrames(7, page, { diff: true });
  // In a diff "- " marks what is gone: the frame's own line is marked as
  // changed, which it is.
  assert.equal(result.outline, '# Checkout\n~ frame "Card details" [f12]\n  ~ textbox "Card number" [f12e1] = "4242"\n  + button "Pay now" [f12e3]\n  - link "Use another card" [f12e4]',
    'what the frame says is gone stays gone');

  // A frame that has loaded another document has no earlier outline: it
  // answers with all it has, and those lines are new, not gone. So are the
  // lines of a frame inside it.
  setTab([
    TOP,
    cardFrame({ answer: (message) => {
      assert.equal(message.options.diff, true);
      assert.equal(message.options.texts, true, 'the frame notes its text when the page does');
      return outlineOf([
        '> No earlier outline of this page to compare with; this is the page as it is.',
        '### Receipt', '- button "Print receipt" [f12e1]', '- frame "Totals" [frame:0]'
      ], { mode: 'outline', frames: [{ index: 0, name: 'Totals', placed: true }] });
    } }),
    { frameId: 14, parentFrameId: 12, url: 'https://pay.example/totals', index: 0, scripts: true,
      answer: () => outlineOf(['> No earlier outline of this page to compare with; this is the page as it is.', '- link "Tax details" [f14e1]'], { mode: 'outline' }) }
  ]);
  // A page with no earlier outline of its own lists everything as it is,
  // its frame at its place: nothing there is marked as a change. (A frame's
  // headings are left out of an answer to diff, as they are from any diff.)
  const asItIs = await dispatcher.fsbOutlineWithFrames(7, {
    success: true, mode: 'outline', elementCount: 1, totalElements: 1,
    outline: '> No earlier outline of this page to compare with; this is the page as it is.\n- button "Before" [e1]\n- frame "Card details" [frame:0]',
    frames: [{ index: 0, name: 'Card details', placed: true }]
  }, { diff: true, texts: true });
  assert.equal(asItIs.outline, [
    '> No earlier outline of this page to compare with; this is the page as it is.',
    '- button "Before" [e1]',
    '- frame "Card details" [f12]',
    '  - button "Print receipt" [f12e1]',
    '  - frame "Totals" [f14]',
    '    - link "Tax details" [f14e1]'
  ].join('\n'));
  const fresh = await dispatcher.fsbOutlineWithFrames(7, page, { diff: true, texts: true });
  assert.equal(fresh.outline, [
    '# Checkout',
    '~ frame "Card details" [f12]',
    '  + button "Print receipt" [f12e1]',
    '  + frame "Totals" [f14]',
    '    + link "Tax details" [f14e1]'
  ].join('\n'));

  // A diff of what some words match, with a change only inside the frame: the
  // page's sentence is no longer true, and what the page left out still is.
  setTab([TOP, cardFrame({ answer: (message) => {
    assert.equal(message.options.find, 'pay');
    return outlineOf(['> Since the last outline, matching "pay": 1 added (+), 0 changed (~), 0 gone (-).', '+ button "Pay now" [f12e3]'], { mode: 'diff' });
  } })]);
  const others = '> 2 other changes on the page are not listed; the next diff starts after them.';
  const matching = await dispatcher.fsbOutlineWithFrames(7, {
    ...page, outline: `# Checkout\n> No element matching "pay" changed since the last outline.\n${others}`
  }, { diff: true, find: 'pay' });
  assert.equal(matching.outline, `# Checkout\n${others}\n~ frame "Card details" [f12]\n  + button "Pay now" [f12e3]`);

  setTab([TOP, cardFrame({ answer: () => outlineOf(['> No element changed since the last outline.'], { mode: 'diff' }) })]);
  const same = await dispatcher.fsbOutlineWithFrames(7, page, { diff: true });
  assert.equal(same.outline, '# Checkout\n> No element changed since the last outline.');
});

test('the page\'s own outline stands when its frames cannot be worked out', async () => {
  setTab([TOP, cardFrame()]);
  tab.allFrames = async () => ({ not: 'a list' });
  const result = await dispatcher.fsbOutlineWithFrames(7, PAGE(), {});
  assert.match(result.outline, /^- frame "Card details" \(not read\)$/m);
  assert.match(result.outline, /^- button "After" \[e2\]$/m);
  assert.equal(result.framesRead, 0);
  assert.equal(result.elementCount, 2);
});

// ---- read_page ------------------------------------------------------------

test('read_page takes the text of each frame under a heading that names it', async () => {
  const asked = [];
  const reads = (text) => (message) => { asked.push(message); return { success: true, text }; };
  setTab([
    TOP,
    { frameId: 12, parentFrameId: 0, url: 'https://pay.example/card?session=abc', index: 0, answer: reads('Card details\nFRAME-SECRET-42') },
    { frameId: 13, parentFrameId: 0, url: 'https://ads.example/pixel', index: 1, width: 1, height: 1, answer: reads('tracking') },
    { frameId: 14, parentFrameId: 12, url: 'https://pay.example/receipt', index: 0, answer: reads('LEAF-NOTE-7') },
    { frameId: 15, parentFrameId: 0, url: 'chrome-extension://other/frame.html', index: 2, locked: true },
    { frameId: 16, parentFrameId: 0, url: 'https://empty.example/', index: 3, answer: reads('   ') }
  ]);
  const result = await dispatcher.fsbReadFrames(7, { full: true });
  assert.equal(result.text, [
    '--- Frame f12 (pay.example/card) ---\nCard details\nFRAME-SECRET-42',
    '--- Frame f14 (pay.example/receipt) ---\nLEAF-NOTE-7'
  ].join('\n\n'), 'no query string in the heading, no pixel, no empty frame');
  assert.equal(result.framesRead, 3, 'the empty frame was read');
  assert.equal(result.framesSkipped, 1, 'the frame no script may enter');
  assert.deepEqual(asked[0], { action: 'readPage', params: { full: true, scope: 'all', frames: true }, _fsbFrame: true });
  assert.equal(tab.sent.some((entry) => entry.frameId === 13), false, 'a frame under 20 px is not asked');

  await dispatcher.fsbReadFrames(7, {});
  assert.equal(asked[asked.length - 1].params.full, false, 'the screen, unless the caller asked for the whole page');
});

test('read_page takes 8,000 characters of a frame and says how much is left', async () => {
  setTab([TOP, { frameId: 12, parentFrameId: 0, url: 'https://pay.example/terms', index: 0, answer: () => ({ success: true, text: 'x'.repeat(8500) }) }]);
  const result = await dispatcher.fsbReadFrames(7, { full: true });
  assert.equal(result.text, `--- Frame f12 (pay.example/terms) ---\n${'x'.repeat(8000)}\n[The frame's text goes on: 500 more characters.]`);
});

test('read_page reads eight frames and counts the rest', async () => {
  const frames = [];
  for (let i = 0; i < 10; i++) frames.push({ frameId: 20 + i, parentFrameId: 0, url: `https://w${i}.example/`, index: i, answer: () => ({ success: true, text: `widget ${i}` }) });
  setTab([TOP, ...frames]);
  const result = await dispatcher.fsbReadFrames(7, {});
  assert.equal(result.framesRead, 8);
  assert.equal(result.framesSkipped, 2);
  assert.equal(result.text.includes('widget 7'), true);
  assert.equal(result.text.includes('widget 8'), false);
});

test('read_page counts the frames past the third level as not read', async () => {
  const text = (value) => () => ({ success: true, text: value });
  const chain = [1, 2, 3, 4].map((level) => ({ frameId: 30 + level, parentFrameId: level === 1 ? 0 : 29 + level, url: `https://l${level}.example/`, index: 0, answer: text(`level ${level}`) }));
  setTab([TOP, ...chain, { frameId: 44, parentFrameId: 33, url: 'https://pixel.example/', index: 1, width: 1, height: 1, answer: text('tracking') }]);
  const result = await dispatcher.fsbReadFrames(7, {});
  assert.match(result.text, /level 3$/);
  assert.equal(result.framesRead, 3);
  assert.equal(result.framesSkipped, 1, 'the fourth level, not the pixel beside it');
  assert.equal(tab.sent.some((entry) => entry.frameId === 34), false);

  setTab([TOP, ...chain.slice(0, 3)]);
  assert.equal((await dispatcher.fsbReadFrames(7, {})).framesSkipped, 0, 'three levels are read whole');
});

// ---- actions --------------------------------------------------------------

const CLICK = { name: 'click', _route: 'content' };

test('with the flag off a frame ref is a selector like any other', () => {
  dispatcher._setFramesForTest(false);
  assert.equal(dispatcher._getFrames(), false);
  assert.equal(dispatcher.fsbFrameTarget(CLICK, { selector: 'f12e7' }), null);
});

test('with the flag on a frame ref sends the action to its frame', () => {
  dispatcher._setFramesForTest(true);
  try {
    const params = { selector: 'F12E7', text: 'hello' };
    assert.deepEqual(dispatcher.fsbFrameTarget(CLICK, params), { frameId: 12, label: 'f12', params: { selector: 'e7', text: 'hello' } });
    assert.deepEqual(params, { selector: 'F12E7', text: 'hello' }, 'the caller\'s params are left alone');
    for (const selector of ['e7', '#f12e7', '.f12e7', 'form f12e7', undefined, null, 12]) {
      assert.equal(dispatcher.fsbFrameTarget(CLICK, { selector }), null, `${selector} is the page's own`);
    }
    assert.equal(dispatcher.fsbFrameTarget(CLICK, null), null);
  } finally {
    dispatcher._setFramesForTest(false);
  }
});

test('a frame ref is refused where it cannot work', () => {
  dispatcher._setFramesForTest(true);
  try {
    const frame = dispatcher.fsbFrameTarget(CLICK, { selector: 'f12' }).refusal;
    assert.equal(frame.success, false);
    assert.equal(frame.errorCode, 'FRAME_REF_NOT_AN_ELEMENT');
    assert.equal(frame.error, 'f12 names a frame, not an element.');
    assert.match(frame.recoveryHint, /such as f12e1/);

    for (const toolDef of [{ name: 'upload_file', _route: 'cdp' }, { name: 'fill_credential', _route: 'background' }]) {
      const refusal = dispatcher.fsbFrameTarget(toolDef, { selector: 'f12e7' }).refusal;
      assert.equal(refusal.errorCode, 'FRAME_TOOL_UNAVAILABLE');
      assert.equal(refusal.error, `${toolDef.name} cannot act inside a frame.`);
      assert.match(refusal.recoveryHint, /click, type_text/);
    }
    assert.equal(dispatcher.fsbFrameTarget(null, { selector: 'f12e7' }).refusal.errorCode, 'FRAME_TOOL_UNAVAILABLE');
  } finally {
    dispatcher._setFramesForTest(false);
  }
});

const target = { frameId: 12, label: 'f12', params: { selector: 'e2' } };
const actingFrame = (answer, extra = {}) => ({ frameId: 12, parentFrameId: 0, url: 'https://pay.example/card?session=abc', index: 0, scripts: true, answer, ...extra });

test('an action runs in the frame and its answer names the frame', async () => {
  dispatcher._setFastWaitsForTest(false);
  setTab([TOP, actingFrame(() => ({ success: true, clicked: '#pay', hadEffect: true }))]);
  const result = await dispatcher.fsbRunFrameAction(7, target, 'click');
  assert.deepEqual(result, { success: true, clicked: '#pay', hadEffect: true, frame: 'f12' });
  assert.deepEqual(tab.sent, [{
    tabId: 7, frameId: 12,
    message: { action: 'executeAction', tool: 'click', params: { selector: 'e2' }, source: 'mcp-manual', _fsbFrame: true }
  }]);

  // The frame's own refusal comes back as it is.
  setTab([TOP, actingFrame(() => ({ success: false, error: 'Unknown ref "e2". Use refs from the latest page snapshot.' }))]);
  const refused = await dispatcher.fsbRunFrameAction(7, target, 'click');
  assert.deepEqual(refused, { success: false, error: 'Unknown ref "e2". Use refs from the latest page snapshot.', frame: 'f12' });
});

test('with adaptive waits the action in a frame gets the short wait, and its marks stay inside', async () => {
  dispatcher._setFastWaitsForTest(true);
  try {
    setTab([TOP, actingFrame(() => ({ success: true, clicked: '#pay', _fsbSettled: true, _fsbSettledMs: 124 }))]);
    const result = await dispatcher.fsbRunFrameAction(7, target, 'click');
    assert.deepEqual(result, { success: true, clicked: '#pay', frame: 'f12' });
    assert.deepEqual(tab.sent[0].message.settleWindow, { minMs: 120, quietMs: 120, fullMs: 450 });
  } finally {
    dispatcher._setFastWaitsForTest(false);
  }
});

test('nothing is sent to a frame that is not on the page', async () => {
  setTab([TOP]);
  const result = await dispatcher.fsbRunFrameAction(7, target, 'click');
  assert.equal(result.success, false);
  assert.equal(result.errorCode, 'FRAME_GONE');
  assert.equal(result.error, 'This frame is no longer on the page.');
  assert.equal(result.frame, 'f12');
  assert.equal('mayHaveExecuted' in result, false);
  assert.deepEqual(tab.sent, []);
});

test('a frame that loaded another document refuses the old ref', async () => {
  setTab([TOP, actingFrame(() => ({ success: true }), { scripts: false })]);
  const result = await dispatcher.fsbRunFrameAction(7, target, 'click');
  assert.equal(result.errorCode, 'FRAME_GONE');
  assert.match(result.error, /loaded another document since the outline/);
  assert.equal('mayHaveExecuted' in result, false);
  assert.equal('outcome' in result, false);
  assert.deepEqual(tab.injected, [], 'the scripts are not put in for an action');
  assert.equal(tab.sent.length, 1);
});

test('a click that makes its frame load another document is answered by that', async () => {
  setTab([TOP, actingFrame((message, frame) => {
    frame.documentId = 'doc-next';
    frame.url = 'https://pay.example/done?order=991';
    throw new Error(CHANNEL_CLOSED);
  })]);
  const result = await dispatcher.fsbRunFrameAction(7, target, 'click');
  assert.deepEqual(result, {
    success: true, frame: 'f12', hadEffect: true, frameNavigated: true, frameUrl: 'pay.example/done',
    note: 'The frame loaded another document after the action. Its refs are new: take a new outline.'
  });
});

test('a click that reloads its frame at the same address is answered by that too', async () => {
  setTab([TOP, actingFrame((message, frame) => {
    frame.documentId = 'doc-again';
    throw new Error(CHANNEL_CLOSED);
  })]);
  const result = await dispatcher.fsbRunFrameAction(7, target, 'click');
  assert.equal(result.success, true);
  assert.equal(result.frameNavigated, true);
  assert.equal(result.frameUrl, 'pay.example/card');
});

test('a click that closes its frame is answered by that', async () => {
  setTab([TOP, actingFrame(() => {
    tab.frames.delete(12);
    throw new Error(CHANNEL_CLOSED);
  })]);
  const result = await dispatcher.fsbRunFrameAction(7, target, 'click');
  assert.deepEqual(result, { success: true, frame: 'f12', hadEffect: true, frameClosed: true, note: 'The frame left the page after the action.' });
});

test('a lost answer from a frame that still shows the same document leaves the outcome unknown', async () => {
  setTab([TOP, actingFrame(() => { throw new Error(CHANNEL_CLOSED); })]);
  const startedAt = Date.now();
  const result = await dispatcher.fsbRunFrameAction(7, target, 'click');
  assert.equal(result.success, false);
  assert.equal(result.outcome, 'unknown');
  assert.equal(result.mayHaveExecuted, true);
  assert.equal(result.errorCode, 'FRAME_GONE');
  assert.equal(result.frame, 'f12');
  assert.equal(result.tool, 'click');
  assert.equal('mayHaveRun' in result, false, 'the internal mark does not leave');
  assert.ok(Date.now() - startedAt >= 250, 'the frame was given time to show what it did');
});

test('a read inside a frame is never answered by where the frame went', async () => {
  setTab([TOP, actingFrame((message, frame) => {
    frame.documentId = 'doc-next';
    throw new Error(CHANNEL_CLOSED);
  })]);
  const result = await dispatcher.fsbRunFrameAction(7, target, 'get_text');
  assert.equal(result.success, false);
  assert.equal(result.outcome, 'unknown');
});

test('where the browser cannot say what a frame shows, a lost answer is unknown', async () => {
  setTab([TOP, actingFrame((message, frame) => {
    frame.documentId = 'doc-next';
    throw new Error(CHANNEL_CLOSED);
  })]);
  const getFrame = chrome.webNavigation.getFrame;
  chrome.webNavigation.getFrame = undefined;
  try {
    const result = await dispatcher.fsbRunFrameAction(7, target, 'click');
    assert.equal(result.outcome, 'unknown');
    assert.equal(result.mayHaveExecuted, true);
    assert.equal(tab.sent.length, 1, 'the action was still sent');
  } finally {
    chrome.webNavigation.getFrame = getFrame;
  }
});

// ---- get_page_snapshot ----------------------------------------------------

async function snapshot(payload) {
  const messages = [];
  const client = {
    async _sendToContentScript(tabId, message) {
      messages.push({ tabId, message });
      return PAGE();
    }
  };
  const result = await dispatcher.dispatchMcpMessageRoute({
    type: 'mcp:get-page-snapshot',
    payload: { agentId: 'agent_frames', ...payload },
    client
  });
  return { result, messages };
}

test('get_page_snapshot leaves frames alone with the flag off', async () => {
  dispatcher._setFramesForTest(false);
  setTab([TOP, cardFrame(), receiptFrame()]);
  const { result, messages } = await snapshot({ format: 'outline' });
  assert.equal(result.success, true);
  assert.equal('frames' in messages[0].message.options, false);
  assert.equal(result.snapshot, PAGE().outline, 'the page\'s answer as it came');
  assert.equal('framesRead' in result, false);
  assert.deepEqual(tab.sent, []);
  assert.deepEqual(tab.probes, []);
});

test('get_page_snapshot notes the page\'s text only while results carry the page', async () => {
  dispatcher._setFramesForTest(false);
  setTab([TOP]);
  const plainCall = await snapshot({ format: 'outline', diff: true });
  assert.equal('texts' in plainCall.messages[0].message.options, false);
  const markdown = await snapshot({});
  assert.equal(markdown.messages[0].message.action, 'getMarkdownSnapshot');
  assert.deepEqual(markdown.messages[0].message.options, { charBudget: 12000, maxElements: 80 });
  dispatcher._setPageInResultsForTest(true);
  try {
    // The markdown snapshot starts the refs over: the page notes how it
    // stands, so the next action's result has something to compare with.
    const based = await snapshot({});
    assert.deepEqual(based.messages[0].message.options, { charBudget: 12000, maxElements: 80, baseline: true });
    // The next result's diff says which text is new since this outline.
    const noted = await snapshot({ format: 'outline', diff: true });
    assert.equal(noted.messages[0].message.options.texts, true);
    assert.equal(noted.messages[0].message.options.diff, true);
    assert.equal('bare' in noted.messages[0].message.options, false, 'the tool\'s own outline keeps its title');
    assert.equal('maxChars' in noted.messages[0].message.options, false);
  } finally {
    dispatcher._setPageInResultsForTest(false);
  }
});

test('get_page_snapshot reads frames with the flag on', async () => {
  dispatcher._setFramesForTest(true);
  try {
    setTab([TOP, cardFrame(), receiptFrame()]);
    const { result, messages } = await snapshot({ format: 'outline', max_items: 30 });
    assert.equal(messages[0].message.action, 'getOutline');
    assert.equal(messages[0].message.options.frames, true);
    assert.equal(result.success, true);
    assert.equal(result.format, 'outline');
    assert.match(result.snapshot, /- frame "Card details" \[f12\]\n  ### Card details\n  - textbox "Card number" \[f12e1\]/);
    assert.match(result.snapshot, /    - button "Print" \[f14e1\]/);
    assert.equal(result.elementCount, 5);
    assert.equal(result.totalElements, 5);
    assert.equal(result.framesRead, 2);
    assert.equal('framesSkipped' in result, false);
    assert.equal(tab.asked[0].options.maxItems, 30);

    // A frame that cannot be read is counted in the result.
    setTab([TOP, cardFrame({ locked: true })]);
    const locked = await snapshot({ format: 'outline' });
    assert.match(locked.result.snapshot, /^- frame "Card details" \(not read\)$/m);
    assert.deepEqual(locked.result.framesSkipped, { count: 1 });
    assert.equal('framesRead' in locked.result, false);

    // The markdown snapshot does not read frames.
    setTab([TOP, cardFrame(), receiptFrame()]);
    const messagesMd = [];
    await dispatcher.dispatchMcpMessageRoute({
      type: 'mcp:get-page-snapshot',
      payload: { agentId: 'agent_frames' },
      client: { async _sendToContentScript(tabId, message) { messagesMd.push(message); return { success: true, markdownSnapshot: '# Checkout', elementCount: 0 }; } }
    });
    assert.equal(messagesMd[0].action, 'getMarkdownSnapshot');
    assert.deepEqual(tab.sent, []);
  } finally {
    dispatcher._setFramesForTest(false);
  }
});

// ---- the bridge: read_page and actions ------------------------------------

const fs = require('node:fs');
const vm = require('node:vm');

// The bridge client as the service worker loads it, with the dispatcher's
// frame functions (they run against the fake Chrome above).
function loadBridge({ page = { success: true, text: 'Order', charCount: 5 } } = {}) {
  const calls = { content: [], reports: 0 };
  const context = {
    console, Date, Math, EventTarget, CustomEvent, Promise,
    setTimeout, clearTimeout,
    setInterval: () => 0,
    clearInterval: () => {},
    WebSocket: class FakeWebSocket {},
    chrome: {
      storage: { session: { set: async () => {}, get: async () => ({}) }, local: { set: async () => {}, get: async () => ({}) } },
      alarms: { create: async () => {}, clear: async () => {} },
      runtime: { onMessage: { addListener: () => {}, removeListener: () => {} } }
    },
    dispatchMcpMessageRoute: async () => ({ success: true }),
    dispatchMcpToolRoute: async () => ({ success: true }),
    hasMcpToolRoute: () => false,
    getToolByNameOrVerb: (name) => ({
      upload_file: { name, _route: 'cdp', _cdpVerb: 'uploadFile' },
      click: { name, _route: 'content', _emitChangeReport: true }
    }[name] || { name, _route: 'content' }),
    wrapWithChangeReport: async (args) => { calls.reports++; return args.execute(); },
    resolveAgentTabOrError: async () => ({ success: true, tabId: 7, ownershipToken: null, skipGate: true }),
    fsbFramesOn: dispatcher._getFrames,
    fsbReadFrames: dispatcher.fsbReadFrames,
    fsbFrameTarget: dispatcher.fsbFrameTarget,
    fsbRunFrameAction: dispatcher.fsbRunFrameAction,
    globalThis: null
  };
  context.globalThis = context;
  const source = fs.readFileSync(path.join(__dirname, '..', 'extension', 'ws', 'mcp-bridge-client.js'), 'utf8');
  vm.runInNewContext(`${source}\nthis.__bridgeTest = { MCPBridgeClient };`, context, { filename: 'extension/ws/mcp-bridge-client.js' });
  const client = new context.__bridgeTest.MCPBridgeClient({ inboundAuthorityReady: false, delegationAuthorityReady: false });
  client._sendToContentScript = async (tabId, message) => {
    calls.content.push({ tabId, message });
    return message.action === 'readPage' ? page : { success: true, clicked: message.params.selector };
  };
  return { client, calls };
}
const plain = (value) => JSON.parse(JSON.stringify(value));

test('read_page does not look into frames with the flag off', async () => {
  dispatcher._setFramesForTest(false);
  setTab([TOP, { frameId: 12, parentFrameId: 0, url: 'https://pay.example/card', index: 0, answer: () => ({ success: true, text: 'inside' }) }]);
  const { client, calls } = loadBridge();
  const result = await client._handleReadPage({ agentId: 'agent_frames', full: true });
  assert.deepEqual(plain(result), { success: true, text: 'Order', charCount: 5 });
  assert.deepEqual(plain(calls.content[0].message), { action: 'readPage', params: { full: true } });
  assert.deepEqual(tab.sent, []);
  assert.deepEqual(tab.probes, []);
});

test('read_page adds the text of the page\'s frames with the flag on', async () => {
  dispatcher._setFramesForTest(true);
  try {
    setTab([
      TOP,
      { frameId: 12, parentFrameId: 0, url: 'https://pay.example/card', index: 0, answer: () => ({ success: true, text: 'FRAME-SECRET-42' }) },
      { frameId: 15, parentFrameId: 0, url: 'chrome-extension://other/frame.html', index: 1, locked: true }
    ]);
    const { client, calls } = loadBridge({ page: { success: true, text: 'Order', charCount: 5, note: 'The page goes on below.' } });
    const result = plain(await client._handleReadPage({ agentId: 'agent_frames', full: true, scope: 'all' }));
    assert.deepEqual(plain(calls.content[0].message), { action: 'readPage', params: { full: true, scope: 'all', frames: true } },
      'the page is told its frames are read, so it does not say they were skipped');
    assert.equal(result.text, 'Order\n\n--- Frame f12 (pay.example/card) ---\nFRAME-SECRET-42');
    assert.equal(result.charCount, result.text.length);
    assert.equal(result.framesRead, 1);
    assert.deepEqual(result.framesSkipped, { count: 1 });
    assert.equal(result.note, 'The page goes on below. 1 frame of this page could not be read.');
    assert.equal(tab.sent[0].message.params.full, true, 'the frame is read as the page was');
  } finally {
    dispatcher._setFramesForTest(false);
  }
});

test('read_page with the flag on leaves a page without frames, and a failed read, as they are', async () => {
  dispatcher._setFramesForTest(true);
  try {
    setTab([TOP]);
    const page = { success: true, text: 'Order', charCount: 5 };
    let h = loadBridge({ page });
    assert.equal(await h.client._handleReadPage({ agentId: 'agent_frames' }), page);

    setTab([TOP, { frameId: 12, parentFrameId: 0, url: 'https://pay.example/card', index: 0, answer: () => ({ success: true, text: 'inside' }) }]);
    const failed = { success: false, error: 'Content script unavailable' };
    h = loadBridge({ page: failed });
    assert.equal(await h.client._handleReadPage({ agentId: 'agent_frames' }), failed);
    assert.deepEqual(tab.sent, [], 'no frame is read for a page that could not be');

    // A page whose only text is inside a frame.
    setTab([TOP, { frameId: 12, parentFrameId: 0, url: 'https://pay.example/card', index: 0, answer: () => ({ success: true, text: 'inside' }) }]);
    h = loadBridge({ page: { success: true, text: '[No readable text content on page]', charCount: 0 } });
    const result = plain(await h.client._handleReadPage({ agentId: 'agent_frames' }));
    assert.equal(result.text, '--- Frame f12 (pay.example/card) ---\ninside');
    assert.equal(result.charCount, result.text.length);
    assert.equal('framesSkipped' in result, false);
    assert.equal('note' in result, false);

    // Several that could not be read.
    setTab([
      TOP,
      { frameId: 15, parentFrameId: 0, url: 'chrome-extension://other/a.html', index: 0, locked: true },
      { frameId: 16, parentFrameId: 0, url: 'chrome-extension://other/b.html', index: 1, locked: true }
    ]);
    h = loadBridge({ page });
    const skipped = plain(await h.client._handleReadPage({ agentId: 'agent_frames' }));
    assert.equal(skipped.text, 'Order');
    assert.equal(skipped.framesRead, 0);
    assert.equal(skipped.note, '2 frames of this page could not be read.');
  } finally {
    dispatcher._setFramesForTest(false);
  }
});

const act = (client, tool, params) => client._handleExecuteAction({ tool, params, agentId: 'agent_frames' });

test('an action with a frame ref goes to the frame, and takes no change report of the page', async () => {
  dispatcher._setFramesForTest(true);
  try {
    setTab([TOP, { frameId: 12, parentFrameId: 0, url: 'https://pay.example/card', index: 0, scripts: true, answer: () => ({ success: true, clicked: '#pay', hadEffect: true }) }]);
    const { client, calls } = loadBridge();
    const result = plain(await act(client, 'click', { selector: 'f12e2' }));
    assert.deepEqual(result, { success: true, clicked: '#pay', hadEffect: true, frame: 'f12' });
    assert.deepEqual(calls.content, [], 'the page\'s own script is not asked');
    assert.equal(calls.reports, 0);
    assert.deepEqual(plain(tab.sent), [{
      tabId: 7, frameId: 12,
      message: { action: 'executeAction', tool: 'click', params: { selector: 'e2' }, source: 'mcp-manual', _fsbFrame: true }
    }]);

    // The page's own elements go the way they went.
    const own = plain(await act(client, 'click', { selector: '#buy' }));
    assert.equal(own.clicked, '#buy');
    assert.equal(calls.content.length, 1);
    assert.equal(calls.reports, 1);
  } finally {
    dispatcher._setFramesForTest(false);
  }
});

test('an action that cannot work on a frame ref is refused before anything is sent', async () => {
  dispatcher._setFramesForTest(true);
  try {
    setTab([TOP, { frameId: 12, parentFrameId: 0, url: 'https://pay.example/card', index: 0, scripts: true, answer: () => ({ success: true }) }]);
    const { client, calls } = loadBridge();
    const frame = plain(await act(client, 'click', { selector: 'f12' }));
    assert.equal(frame.success, false);
    assert.equal(frame.errorCode, 'FRAME_REF_NOT_AN_ELEMENT');
    const upload = plain(await act(client, 'upload_file', { selector: 'f12e2', file_path: '/tmp/a.txt' }));
    assert.equal(upload.errorCode, 'FRAME_TOOL_UNAVAILABLE');
    assert.deepEqual(tab.sent, []);
    assert.deepEqual(calls.content, []);
    assert.equal(calls.reports, 0);
  } finally {
    dispatcher._setFramesForTest(false);
  }
});

test('with the flag off a frame ref is sent to the page like any selector', async () => {
  dispatcher._setFramesForTest(false);
  setTab([TOP, { frameId: 12, parentFrameId: 0, url: 'https://pay.example/card', index: 0, scripts: true, answer: () => ({ success: true }) }]);
  const { client, calls } = loadBridge();
  const result = plain(await act(client, 'click', { selector: 'f12e2' }));
  assert.equal(result.clicked, 'f12e2');
  assert.equal(calls.content[0].message.params.selector, 'f12e2');
  assert.equal(calls.reports, 1);
  assert.deepEqual(tab.sent, []);
});

// ---- the page in results (fsbMcpPageInResults) with frames -----------------

test('the page a result carries has its frames\' lines when frames are on', async () => {
  dispatcher._setFramesForTest(true);
  dispatcher._setPageInResultsForTest(true);
  try {
    setTab([TOP, cardFrame(), receiptFrame()]);
    const sent = [];
    const send = async (message) => { sent.push(message); return PAGE(); };
    const result = { success: true, tool: 'navigate', tabId: 7, loaded: true };
    const answered = await dispatcher.fsbPageForResult({ tabId: 7, toolName: 'navigate', params: {}, result, send });
    assert.equal(sent.length, 1);
    assert.equal(sent[0].options.frames, true, 'the page names its frames');
    assert.equal(sent[0].options.bare, true);
    assert.equal(answered.page, [
      '# Checkout',
      '> URL: https://shop.example/checkout',
      '## Order',
      '- button "Before" [e1]',
      '- frame "Card details" [f12]',
      '  ### Card details',
      '  - textbox "Card number" [f12e1]',
      '  - frame "Receipt" [f14]',
      '    - button "Print" [f14e1]',
      '  - button "Pay" [f12e2]',
      '- button "After" [e2]'
    ].join('\n'));
    assert.equal(tab.asked[0].options.texts, true, 'a frame notes its text as the page does');
    assert.equal(tab.asked[0].options.asFrame, true);

    // An action: what changed, in the page and in its frames.
    setTab([TOP, cardFrame({ answer: () => outlineOf(['~ textbox "Card number" [f12e1] = "4242"', '+ text "Card accepted"'], { mode: 'diff' }) })]);
    const changed = await dispatcher.fsbPageForResult({
      tabId: 7, toolName: 'type_text', params: {}, result: { success: true, typed: '4242', frame: 'f12' },
      send: async () => ({
        success: true, mode: 'diff', elementCount: 0, totalElements: 0,
        outline: '> No element changed since the last outline.',
        frames: [{ index: 0, name: 'Card details', placed: false }]
      })
    });
    assert.equal(changed.page, '~ frame "Card details" [f12]\n  ~ textbox "Card number" [f12e1] = "4242"\n  + text "Card accepted"');
    assert.equal(changed.frame, 'f12');
  } finally {
    dispatcher._setFramesForTest(false);
    dispatcher._setPageInResultsForTest(false);
  }
});

test('frames that do not answer in time do not cost a result the page\'s own lines', async () => {
  dispatcher._setFramesForTest(true);
  dispatcher._setPageInResultsForTest(true);
  try {
    setTab([TOP, cardFrame({ scripts: true, answer: () => new Promise(() => {}) })]);
    const started = Date.now();
    const answered = await dispatcher.fsbPageForResult({
      tabId: 7, toolName: 'navigate', params: {}, result: { success: true, loaded: true }, send: async () => PAGE()
    });
    const took = Date.now() - started;
    assert.ok(took >= 1400 && took < 2500, `${took} ms`);
    assert.match(answered.page, /^- frame "Card details" \(not read\)$/m);
    assert.match(answered.page, /^- button "After" \[e2\]$/m);
    assert.equal(answered.page.includes('[frame:'), false);
  } finally {
    dispatcher._setFramesForTest(false);
    dispatcher._setPageInResultsForTest(false);
  }
});
