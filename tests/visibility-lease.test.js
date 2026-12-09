'use strict';

/**
 * Visibility lease: the override FSB holds on a controlled tab so that its
 * page renders in the background. Runs against a recorded fake of the Chrome
 * APIs; the behaviour of Chrome itself is covered by the live rig.
 */
const assert = require('assert');
const path = require('path');

const MODULE = path.join(__dirname, '..', 'extension', 'utils', 'visibility-lease.js');
const PAGE = 'https://example.com/';
const EMULATION = 'Emulation.setFocusEmulationEnabled';

function loadLease({ stored = {}, failing = [], discardable = true, url = PAGE, controlled = [7], timing = null } = {}) {
  const sent = [];
  const tabUpdates = [];
  const listeners = { detach: [], removed: [], changed: [] };
  let reads = 0;
  const pending = [];
  globalThis.chrome = {
    debugger: {
      sendCommand: async (target, method, params) => {
        sent.push({ tabId: target.tabId, method, params });
        if (pending.length && method === EMULATION && params.enabled) await pending.shift();
        if (failing.includes(method)) throw new Error(`${method} refused`);
        return {};
      },
      onDetach: { addListener: fn => listeners.detach.push(fn) }
    },
    tabs: {
      get: async tabId => ({ id: tabId, url, autoDiscardable: discardable }),
      update: async (tabId, props) => { tabUpdates.push({ tabId, props }); return { id: tabId }; },
      onRemoved: { addListener: fn => listeners.removed.push(fn) }
    },
    storage: {
      local: { get: async () => { reads += 1; return stored; } },
      onChanged: { addListener: fn => listeners.changed.push(fn) }
    }
  };
  const owned = new Set(controlled);
  globalThis.FsbDebuggerSessions = { isAttachedTo: tabId => owned.has(tabId) };
  globalThis.fsbAgentRegistryInstance = { getOwner: tabId => (owned.has(tabId) ? 'agent_1' : null) };
  delete globalThis.FsbVisibilityLease;
  delete require.cache[require.resolve(MODULE)];
  const lease = require(MODULE);
  if (timing) lease._setTimingForTest(timing);
  return {
    lease, sent, tabUpdates, listeners, owned,
    reads: () => reads,
    // The next override request waits for the returned function.
    holdNextEmulation: () => { let release; pending.push(new Promise(resolve => { release = resolve; })); return () => release(); },
    methods: () => sent.map(entry => entry.method),
    emulation: () => sent.filter(entry => entry.method === EMULATION).map(entry => entry.params.enabled),
    setting: value => listeners.changed.forEach(fn => fn({ fsbBackgroundRenderingEnabled: { newValue: value } }, 'local'))
  };
}

const tick = (ms = 0) => new Promise(resolve => setTimeout(resolve, ms));

(async () => {
  // Taking the lease sends the override once, protects the tab from discard
  // and waits for the page's first frame with the pump running.
  {
    const { lease, sent, tabUpdates, methods } = loadLease();
    assert.strictEqual(lease.SETTING_KEY, 'fsbBackgroundRenderingEnabled');
    assert.strictEqual(await lease.hold(7), true);
    assert.strictEqual(await lease.hold(7), true, 'a second hold is a no-op');
    assert.deepStrictEqual(methods(), [EMULATION, 'Page.startScreencast', 'Runtime.evaluate']);
    assert.deepStrictEqual(sent[0], { tabId: 7, method: EMULATION, params: { enabled: true } });
    assert.strictEqual(sent[2].params.awaitPromise, true);
    assert.match(sent[2].params.expression, /requestAnimationFrame/);
    assert.deepStrictEqual(tabUpdates, [{ tabId: 7, props: { autoDiscardable: false } }]);
    assert.strictEqual(lease.isHeld(7), true);
    assert.strictEqual(lease.isHeld(8), false);
    lease.ended(7);
  }

  // A blank tab has nothing to draw yet: the override alone, no frame wait.
  {
    const { lease, methods } = loadLease({ url: 'about:blank' });
    assert.strictEqual(await lease.hold(7), true);
    assert.deepStrictEqual(methods(), [EMULATION]);
    lease.ended(7);
  }

  // The setting switches the override off; nothing is sent to the tab, and the
  // stored value is read once.
  {
    const { lease, sent, tabUpdates, reads } = loadLease({ stored: { fsbBackgroundRenderingEnabled: false } });
    assert.strictEqual(await lease.hold(7), false);
    assert.strictEqual(await lease.touch(7), false);
    assert.strictEqual(await lease.hold(7), false);
    assert.strictEqual(lease.isHeld(7), false);
    assert.deepStrictEqual(sent, []);
    assert.deepStrictEqual(tabUpdates, []);
    assert.strictEqual(reads(), 1);
  }

  // A refused command leaves no lease behind and is followed by an "off", in
  // case a command that timed out lands later. An explicit hold tries again.
  {
    const { lease, emulation } = loadLease({ failing: [EMULATION] });
    assert.strictEqual(await lease.hold(7), false);
    assert.strictEqual(lease.isHeld(7), false);
    assert.deepStrictEqual(emulation(), [true, false]);
    assert.strictEqual(await lease.hold(7), false);
    assert.deepStrictEqual(emulation(), [true, false, true, false]);
  }

  // Activity on a tab the agent does not control sends nothing.
  {
    const { lease, sent } = loadLease({ controlled: [] });
    assert.strictEqual(await lease.touch(7), false);
    assert.deepStrictEqual(sent, []);
  }

  // Activity on a controlled tab takes the lease and starts the pump once.
  {
    const { lease, methods } = loadLease();
    assert.strictEqual(await lease.touch(7), true);
    assert.strictEqual(await lease.touch(7), true);
    assert.deepStrictEqual(methods(), [EMULATION, 'Page.startScreencast', 'Runtime.evaluate']);
    assert.strictEqual(lease.isPumping(7), true);
    lease.ended(7);
  }

  // After a refusal, activity waits before asking Chrome again.
  {
    const { lease, emulation } = loadLease({ failing: [EMULATION], timing: { retryAfterMs: 40 } });
    assert.strictEqual(await lease.touch(7), false);
    assert.strictEqual(await lease.touch(7), false);
    assert.deepStrictEqual(emulation(), [true, false], 'the second touch asked nothing');
    await tick(60);
    assert.strictEqual(await lease.touch(7), false);
    assert.deepStrictEqual(emulation(), [true, false, true, false], 'after the wait it asks again');
  }

  // The pump stops after a quiet period; the lease stays.
  {
    const { lease, methods } = loadLease({ timing: { pumpIdleMs: 20 } });
    await lease.touch(7);
    await tick(50);
    assert.strictEqual(lease.isPumping(7), false);
    assert.strictEqual(lease.isHeld(7), true);
    assert.strictEqual(methods().pop(), 'Page.stopScreencast');
    lease.ended(7);
  }

  // Without agent activity the lease lapses: pump off, override off, discard
  // allowed again. The next activity takes it again and waits for a frame.
  {
    const { lease, tabUpdates, methods, emulation } = loadLease({ timing: { leaseIdleMs: 30 } });
    await lease.touch(7);
    await tick(70);
    assert.strictEqual(lease.isHeld(7), false);
    assert.deepStrictEqual(emulation(), [true, false]);
    assert.ok(methods().includes('Page.stopScreencast'));
    assert.deepStrictEqual(tabUpdates.pop(), { tabId: 7, props: { autoDiscardable: true } });
    const before = methods().length;
    assert.strictEqual(await lease.touch(7), true);
    assert.deepStrictEqual(methods().slice(before), [EMULATION, 'Page.startScreencast', 'Runtime.evaluate']);
    assert.deepStrictEqual(emulation(), [true, false, true]);
    lease.ended(7);
  }

  // Activity keeps the lease from lapsing.
  {
    const { lease, emulation } = loadLease({ timing: { leaseIdleMs: 60 } });
    await lease.touch(7);
    for (let i = 0; i < 4; i += 1) {
      await tick(25);
      await lease.touch(7);
    }
    assert.strictEqual(lease.isHeld(7), true);
    assert.deepStrictEqual(emulation(), [true]);
    lease.ended(7);
  }

  // Frames for one piece of work: a screencast around it when no pump runs,
  // with or without the lease; nothing extra when the pump is already running.
  {
    const { lease, methods } = loadLease({ controlled: [] });
    const result = await lease.withFrames(7, async () => 'captured');
    assert.strictEqual(result, 'captured');
    await tick();
    assert.deepStrictEqual(methods(), ['Page.startScreencast', 'Page.stopScreencast']);
  }
  {
    const { lease, methods } = loadLease();
    await lease.touch(7);
    const before = methods().length;
    await lease.withFrames(7, async () => 'captured');
    await tick();
    assert.strictEqual(methods().length, before, 'the standing pump is reused and left running');
    assert.strictEqual(lease.isPumping(7), true);
    lease.ended(7);
  }

  // The pump does not stop while a capture still runs on it.
  {
    const { lease } = loadLease({ timing: { pumpIdleMs: 15 } });
    await lease.touch(7);
    await lease.withFrames(7, async () => {
      await tick(45);
      assert.strictEqual(lease.isPumping(7), true, 'still pumping mid-capture');
    });
    await tick(45);
    assert.strictEqual(lease.isPumping(7), false, 'stopped once the capture ended and the quiet period ran out');
    lease.ended(7);
  }

  // Work still runs, and its error still surfaces, when the screencast is refused.
  {
    const { lease } = loadLease({ failing: ['Page.startScreencast'], controlled: [] });
    assert.strictEqual(await lease.withFrames(7, async () => 42), 42);
    await assert.rejects(lease.withFrames(7, async () => { throw new Error('capture failed'); }), /capture failed/);
  }

  // A detach Chrome reports ends the lease and lets the tab be discarded again.
  {
    const { lease, tabUpdates, listeners, emulation } = loadLease();
    await lease.hold(7);
    listeners.detach.forEach(fn => fn({ tabId: 7 }, 'canceled_by_user'));
    assert.strictEqual(lease.isHeld(7), false);
    assert.deepStrictEqual(tabUpdates.pop(), { tabId: 7, props: { autoDiscardable: true } });
    // The next session takes the override again instead of trusting old state.
    assert.strictEqual(await lease.hold(7), true);
    assert.deepStrictEqual(emulation(), [true, true]);
    lease.ended(7);
  }

  // A detach FSB asked for is not reported by Chrome; the session module says so.
  {
    const { lease, emulation } = loadLease();
    await lease.hold(7);
    lease.ended(7);
    assert.strictEqual(lease.isHeld(7), false);
    assert.strictEqual(await lease.hold(7), true);
    assert.deepStrictEqual(emulation(), [true, true]);
    lease.ended(7);
  }

  // A tab the user had already protected from discard is left that way.
  {
    const { lease, tabUpdates, listeners } = loadLease({ discardable: false });
    await lease.hold(7);
    listeners.detach.forEach(fn => fn({ tabId: 7 }, 'target_closed'));
    assert.deepStrictEqual(tabUpdates, []);
  }

  // A closed tab is not updated.
  {
    const { lease, tabUpdates, listeners } = loadLease();
    await lease.hold(7);
    listeners.removed.forEach(fn => fn(7));
    assert.strictEqual(lease.isHeld(7), false);
    assert.strictEqual(tabUpdates.length, 1, 'only the first, protecting update');
  }

  // Giving the lease back turns the pump and the override off, keeps the
  // session and lets the tab be discarded again.
  {
    const { lease, sent, tabUpdates } = loadLease();
    await lease.touch(7);
    await lease.release(7);
    assert.deepStrictEqual(sent.slice(-2).map(entry => entry.method), ['Page.stopScreencast', EMULATION]);
    assert.deepStrictEqual(sent.pop().params, { enabled: false });
    assert.deepStrictEqual(tabUpdates.pop(), { tabId: 7, props: { autoDiscardable: true } });
    assert.strictEqual(lease.isHeld(7), false);
  }

  // A lease given back while Chrome is still turning the override on ends
  // with the override off: the "off" is sent after the "on".
  {
    const { lease, emulation, holdNextEmulation } = loadLease();
    const proceed = holdNextEmulation();
    const taking = lease.hold(7);
    await tick();
    await lease.release(7);
    proceed();
    assert.strictEqual(await taking, false);
    assert.strictEqual(lease.isHeld(7), false);
    assert.deepStrictEqual(emulation(), [true, false]);
  }

  // A lease given back before the stored setting has been read never turns
  // the override on.
  {
    const { lease, emulation } = loadLease();
    const taking = lease.hold(7);
    await lease.release(7);
    assert.strictEqual(await taking, false);
    await tick();
    assert.strictEqual(lease.isHeld(7), false);
    assert.deepStrictEqual(emulation(), [false], 'only the precautionary off');
  }

  // Turning the setting off gives every lease back at once; activity then
  // sends nothing. Turning it on again lets the next activity take it.
  {
    const { lease, emulation, tabUpdates, setting, sent } = loadLease({ controlled: [7, 9] });
    await lease.touch(7);
    await lease.touch(9);
    setting(false);
    await tick();
    assert.strictEqual(lease.isHeld(7), false);
    assert.strictEqual(lease.isHeld(9), false);
    assert.deepStrictEqual(emulation(), [true, true, false, false]);
    assert.strictEqual(tabUpdates.filter(update => update.props.autoDiscardable === true).length, 2);
    const before = sent.length;
    assert.strictEqual(await lease.touch(7), false);
    assert.strictEqual(sent.length, before);
    setting(true);
    assert.strictEqual(await lease.touch(7), true);
    lease.ended(7);
  }

  // A change to another key, or in another storage area, changes nothing.
  {
    const { lease, listeners } = loadLease();
    await lease.touch(7);
    listeners.changed.forEach(fn => fn({ fsbBackgroundRenderingEnabled: { newValue: false } }, 'session'));
    listeners.changed.forEach(fn => fn({ debugMode: { newValue: true } }, 'local'));
    assert.strictEqual(lease.isHeld(7), true);
    lease.ended(7);
  }

  console.log('visibility-lease: all checks passed');
  process.exit(0);
})().catch(error => {
  console.error(error);
  process.exit(1);
});
