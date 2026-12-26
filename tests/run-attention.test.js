'use strict';

/**
 * Which tab of an autopilot run the user is shown
 * (extension/utils/run-attention.js): the one it works in comes forward, until
 * the user goes to another tab. That the autopilot's loop asks at the right
 * moments is in tests/agent-loop-pi-e2e.test.js.
 *
 * Run: node tests/run-attention.test.js
 */

const assert = require('assert');
const { create, SPAWN_MS, CLOSE_MS } = require('../extension/utils/run-attention.js');

const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const tick = () => new Promise((resolve) => setImmediate(resolve));

// A browser with tabs in windows. `go` is the user clicking a tab; `open` with
// `front` is Chrome putting a link's new tab before the one it was clicked in.
function browser(tabs) {
  const b = { clock: 1000, tabs: new Map(), focused: 1, calls: [], attention: null };
  let index = 0;
  for (const tab of tabs) b.tabs.set(tab.id, Object.assign({ windowId: 1, active: false, index: index++ }, tab));
  const activate = (id) => {
    const tab = b.tabs.get(id);
    for (const other of b.tabs.values()) if (other.windowId === tab.windowId) other.active = other === tab;
    b.attention.onActivated({ tabId: id, windowId: tab.windowId });
  };
  const chrome = {
    tabs: {
      async get(id) {
        if (!b.tabs.has(id)) throw new Error('No tab with id: ' + id);
        return Object.assign({}, b.tabs.get(id));
      },
      async update(id, props) {
        if (!b.tabs.has(id)) throw new Error('No tab with id: ' + id);
        b.calls.push(['tab', id]);
        if (props.active) activate(id);
        return Object.assign({}, b.tabs.get(id));
      }
    },
    windows: {
      async get(id) { return { id, focused: b.focused === id }; },
      async update(id, props) { b.calls.push(['window', id]); if (props.focused) b.focused = id; }
    }
  };
  b.attention = create({ chrome, now: () => b.clock });
  b.go = activate;
  b.open = (id, props) => {
    b.tabs.set(id, Object.assign({ id, windowId: 1, active: false, index: b.tabs.size }, props));
    if (props && props.front) activate(id);
  };
  b.close = (id) => { b.tabs.delete(id); b.attention.onRemoved(id); };
  b.front = (windowId = 1) => Array.from(b.tabs.values()).filter((tab) => tab.windowId === windowId && tab.active).map((tab) => tab.id);
  return b;
}

// A run that works in `session.tabId`, as ai/agent-loop-pi.js begins it.
async function run(b, tabId) {
  const session = { tabId };
  await b.attention.begin('s1', () => session.tabId);
  return session;
}

test('a tab the run goes to comes forward', async () => {
  const b = browser([{ id: 1, active: true }, { id: 2 }]);
  const session = await run(b, 1);
  session.tabId = 2;
  assert.strictEqual(await b.attention.moved('s1', 1), true);
  assert.deepStrictEqual([b.front(), b.calls], [[2], [['tab', 2]]], 'in its window, and no window is raised');
});

test('a run the user left stays behind, and is followed again when they return', async () => {
  const b = browser([{ id: 1, active: true }, { id: 2 }, { id: 3 }]);
  const session = await run(b, 1);
  b.go(3);
  assert.strictEqual(b.attention.away('s1'), true);
  session.tabId = 2;
  assert.strictEqual(await b.attention.moved('s1', 1), false);
  assert.strictEqual(await b.attention.acting('s1', await b.tabs.get(2)), false);
  assert.deepStrictEqual([b.front(), b.calls], [[3], []], 'nothing pulls the user back');
  b.go(2);
  assert.strictEqual(b.attention.away('s1'), false, 'back on the tab the run works in');
  session.tabId = 1;
  assert.strictEqual(await b.attention.moved('s1', 1), true);
  assert.deepStrictEqual(b.front(), [1]);
});

test('going back to a tab the run has left is still leaving the run', async () => {
  const b = browser([{ id: 1, active: true }, { id: 2 }]);
  const session = await run(b, 1);
  session.tabId = 2;
  await b.attention.moved('s1', 1);
  b.go(1);
  assert.strictEqual(b.attention.away('s1'), true);
});

test('a tab the run\'s call opened and the browser brought forward is not the user leaving', async () => {
  const b = browser([{ id: 1, active: true }]);
  await run(b, 1);
  b.attention.spawned('s1', 5);
  b.open(5, { front: true });
  assert.deepStrictEqual([b.attention.away('s1'), b.front()], [false, [5]]);
  // The run's next call is in its own tab: that one comes back.
  assert.strictEqual(await b.attention.acting('s1', await b.tabs.get(1)), true);
  assert.deepStrictEqual(b.front(), [1]);
});

test('the user choosing that tab later is leaving', async () => {
  const b = browser([{ id: 1, active: true }]);
  await run(b, 1);
  b.attention.spawned('s1', 5);
  b.open(5, {});
  b.clock += SPAWN_MS;
  b.go(5);
  assert.strictEqual(b.attention.away('s1'), true);
});

test('the tab Chrome picks after one of the run\'s tabs closes is not the user\'s choice', async () => {
  const b = browser([{ id: 1, active: true }, { id: 2 }]);
  await run(b, 1);
  b.attention.spawned('s1', 5);
  b.open(5, { front: true });
  b.close(5);
  b.go(2);   // Chrome's pick, not the opener
  assert.strictEqual(b.attention.away('s1'), false);
  b.clock += CLOSE_MS;
  b.go(2);
  assert.strictEqual(b.attention.away('s1'), true, 'a later choice is the user\'s');
});

test('a run that starts in a tab the user is not on starts as left', async () => {
  const b = browser([{ id: 1 }, { id: 2, active: true }]);
  const session = await run(b, 1);
  assert.strictEqual(b.attention.away('s1'), true);
  assert.strictEqual(await b.attention.acting('s1', await b.tabs.get(1)), false);
  assert.deepStrictEqual(b.calls, []);
});

test('a run that goes into the tab the user is on is followed from there', async () => {
  const b = browser([{ id: 1 }, { id: 2, active: true }, { id: 3 }]);
  const session = await run(b, 1);
  session.tabId = 2;
  assert.strictEqual(await b.attention.moved('s1', 1), true);
  assert.deepStrictEqual([b.attention.away('s1'), b.calls], [false, []], 'the tab was in front already');
  session.tabId = 3;
  await b.attention.moved('s1', 1);
  assert.deepStrictEqual(b.front(), [3]);
});

test('an activation that comes while the run starts counts over the first read', async () => {
  const b = browser([{ id: 1 }, { id: 2, active: true }]);
  const session = { tabId: 1 };
  const begun = b.attention.begin('s1', () => session.tabId);
  b.go(1);   // the user comes to the run's tab before the read is back
  await begun;
  assert.strictEqual(b.attention.away('s1'), false);
});

test('tabs of another window are not the run\'s concern', async () => {
  const b = browser([{ id: 1, active: true }, { id: 7, windowId: 2, active: true }, { id: 8, windowId: 2 }]);
  await run(b, 1);
  b.go(8);
  assert.strictEqual(b.attention.away('s1'), false);
});

test('the window goes along only when the one the run left had the focus', async () => {
  const b = browser([{ id: 1, active: true }, { id: 7, windowId: 2, active: true }, { id: 8, windowId: 2 }]);
  const session = await run(b, 1);
  session.tabId = 8;
  await b.attention.moved('s1', 1);
  assert.deepStrictEqual([b.front(2), b.focused, b.calls], [[8], 2, [['tab', 8], ['window', 2]]]);
  // With another application in front no window has the focus, and none is raised.
  b.focused = null;
  b.calls.length = 0;
  session.tabId = 1;
  await b.attention.moved('s1', 2);
  assert.deepStrictEqual([b.front(1), b.focused, b.calls], [[1], null, []], 'its tab was in front of its window already');
});

// Found in review: every window has an active tab, so a run that went into a
// popup was taken for one the user is with again.
test('a popup the run goes into does not bring back a user who has left', async () => {
  const b = browser([{ id: 1, active: true }, { id: 3 }, { id: 9, windowId: 2, active: true }]);
  const session = await run(b, 1);
  b.go(3);
  session.tabId = 9;
  assert.strictEqual(await b.attention.moved('s1', 1), false);
  assert.deepStrictEqual([b.focused, b.calls], [1, []], 'its window is not raised over them');
  b.focused = 2;   // Chrome gives a new popup the focus by itself
  assert.strictEqual(await b.attention.acting('s1', await b.tabs.get(9)), false);
  assert.strictEqual(b.attention.away('s1'), true);
  session.tabId = 1;
  assert.strictEqual(await b.attention.moved('s1', 2), false);
  assert.deepStrictEqual([b.front(), b.calls], [[3], []], 'and the run\'s own tab does not take the place of theirs');
  b.go(1);
  assert.strictEqual(b.attention.away('s1'), false, 'until they come to it');
});

test('a run that comes back from a popup into the tab the user went to is followed again', async () => {
  const b = browser([{ id: 1, active: true }, { id: 3 }, { id: 4 }, { id: 9, windowId: 2, active: true }]);
  const session = await run(b, 1);
  b.go(3);
  session.tabId = 9;
  await b.attention.moved('s1', 1);
  session.tabId = 3;
  assert.strictEqual(await b.attention.moved('s1', 2), true);
  assert.deepStrictEqual([b.attention.away('s1'), b.calls], [false, []]);
  session.tabId = 4;
  await b.attention.moved('s1', 1);
  assert.deepStrictEqual(b.front(), [4]);
});

test('a run that never began here, such as an MCP client\'s, moves nothing', async () => {
  const b = browser([{ id: 1, active: true }, { id: 2 }]);
  assert.strictEqual(await b.attention.moved('s9', 1), false);
  assert.strictEqual(await b.attention.acting('s9', await b.tabs.get(2)), false);
  b.attention.spawned('s9', 2);
  b.go(2);
  assert.deepStrictEqual([b.attention.away('s9'), b.calls], [false, []]);
});

test('nothing is done for a run that has ended, or a tab that is gone', async () => {
  const b = browser([{ id: 1, active: true }, { id: 2 }]);
  const session = await run(b, 1);
  session.tabId = 99;
  assert.strictEqual(await b.attention.moved('s1', 1), false, 'the tab closed under the run');
  session.tabId = 2;
  b.attention.end('s1');
  assert.strictEqual(await b.attention.moved('s1', 1), false);
  await tick();
  assert.deepStrictEqual([b.front(), b.calls], [[1], []]);
});

(async () => {
  let failed = 0;
  for (const [name, fn] of tests) {
    try {
      await fn();
      console.log('  PASS ' + name);
    } catch (error) {
      failed += 1;
      console.error('  FAIL ' + name + '\n' + (error && error.stack || error));
    }
  }
  console.log(`run-attention: ${tests.length - failed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
