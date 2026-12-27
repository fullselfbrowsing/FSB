'use strict';

/**
 * Quick task 260701-2du -- keyboard-attach robustness regression.
 *
 * Proves the CDP keyboard-attach degradation fix (extension/utils/keyboard-emulator.js):
 *
 *   Test 1 (poisoned-cache gone / Tier 0): a FAILED attach must not leave a cached
 *     false-resolving attachPromise forever. After a first sendKeyEvent whose attach
 *     fails (all bounded attempts exhausted), the NEXT keystroke must call
 *     chrome.debugger.attach AGAIN (real retry, not cached false) and can succeed.
 *   Test 2 (external owner preservation / Tier 1a): on an 'Another debugger is
 *     already attached' error, attachDebugger fails with a retryable busy result
 *     without detaching DevTools or another extension.
 *   Test 3 (unowned-tab cleanup): without the shared session owner,
 *     detachDebugger resets state so the next attach starts fresh. Controlled
 *     tabs retain their connection through the shared session owner instead.
 *
 * Zero-framework sibling convention (tests/service-denylist.test.js,
 * tests/network-capture.test.js): passed/failed counters + check(cond,msg) +
 * process.exit(failed>0?1:0). Inline chrome mock installed BEFORE require. Hermetic:
 * no network, small retry counts, near-instant (attach failures resolve immediately;
 * the emulator's own bounded backoff is the only wall time).
 *
 * Run: node tests/keyboard-attach-robustness.test.js  (exit 0 = pass)
 */

let passed = 0;
let failed = 0;
function check(cond, msg) {
  if (cond) { passed++; console.log('  PASS:', msg); }
  else { failed++; console.error('  FAIL:', msg); }
}

// --- Controllable chrome.debugger mock -------------------------------------
// attach() consults a per-call schedule: schedule[i] describes the i-th attach call.
//   { ok: true }                          -> resolve
//   { throw: '<message>' }                -> reject with an Error carrying that message
// Counters record how many times attach/detach/sendCommand were invoked.
const TAB_ID = 4242;

function makeChromeMock(attachSchedule) {
  const counts = { attach: 0, detach: 0, sendCommand: 0 };
  const chromeMock = {
    debugger: {
      attach: async () => {
        const step = attachSchedule[counts.attach] || { ok: true };
        counts.attach++;
        if (step.throw) {
          throw new Error(step.throw);
        }
        return undefined;
      },
      detach: async () => {
        counts.detach++;
        return undefined;
      },
      sendCommand: async () => {
        counts.sendCommand++;
        return {};
      },
      onDetach: { addListener() {} }
    }
  };
  return { chromeMock, counts };
}

// Install a placeholder chrome BEFORE requiring the module (module reads globalThis.chrome
// lazily inside methods, but keep the ordering explicit and hermetic).
globalThis.chrome = makeChromeMock([]).chromeMock;

const { KeyboardEmulator } = require('../extension/utils/keyboard-emulator.js');

(async () => {
  console.log('--- 260701-2du keyboard-attach robustness ---');

  // === Test 1: poisoned-cache gone (Tier 0) ================================
  // The emulator retries up to 3 times per attachDebugger call. To make the FIRST
  // sendKeyEvent fail, reject the first 3 attach calls; then succeed so the SECOND
  // keystroke can attach for real. (Poisoned cache would leave attach count flat at 3.)
  {
    const { chromeMock, counts } = makeChromeMock([
      { throw: 'boom transient 1' },
      { throw: 'boom transient 2' },
      { throw: 'boom transient 3' },
      { ok: true }
    ]);
    globalThis.chrome = chromeMock;

    const emu = new KeyboardEmulator();

    const first = await emu.sendKeyEvent(TAB_ID, 'keyDown', 'a', {});
    const attachAfterFirst = counts.attach;
    check(first && first.success === false, 'Test 1: first keystroke returns success:false when attach fails');
    check(attachAfterFirst === 3, 'Test 1: first keystroke exhausted bounded (3) attach attempts');
    check(emu.attachPromise === null, 'Test 1: attachPromise cleared after failed attach (no poisoned cache)');

    const second = await emu.sendKeyEvent(TAB_ID, 'keyDown', 'a', {});
    check(counts.attach > attachAfterFirst, 'Test 1: second keystroke attempts a REAL attach again (count increased, not cached)');
    check(second && second.success === true, 'Test 1: second keystroke succeeds once attach recovers');
    check(emu.isAttachedTo(TAB_ID) === true, 'Test 1: emulator is attached to the tab after recovery');
  }

  // === Test 2: preserve an external debugger owner (Tier 1a) ===============
  // An already-attached debugger is never force-detached or retried internally.
  {
    const { chromeMock, counts } = makeChromeMock([
      { throw: 'Another debugger is already attached to the tab with id: 4242' }
    ]);
    globalThis.chrome = chromeMock;

    const emu = new KeyboardEmulator();
    const res = await emu.sendKeyEvent(TAB_ID, 'keyDown', 'a', {});

    check(counts.detach === 0, 'Test 2: external debugger owner is never detached');
    check(counts.attach === 1, 'Test 2: external contention is not retried internally');
    check(res && res.success === false && res.code === 'SCREENSHOT_DEBUGGER_BUSY' && res.retryable === true,
      'Test 2: sendKeyEvent returns the typed retryable busy result');
    check(emu.isAttachedTo(TAB_ID) === false, 'Test 2: emulator does not claim the externally owned tab');
  }

  // === Test 2b: another extension's frame on the page ======================
  // debugger-sessions.js has already tried to get past it (FOREIGN_EXTENSION_FRAME).
  {
    const { chromeMock, counts } = makeChromeMock([]);
    globalThis.chrome = chromeMock;
    let asked = 0;
    globalThis.FsbDebuggerSessions = { isAttachedTo: () => false, attach: async () => {
      asked++;
      throw Object.assign(new Error('Another browser extension has a frame.'), { code: 'FOREIGN_EXTENSION_FRAME', retryable: true });
    } };
    const res = await new KeyboardEmulator().sendKeyEvent(TAB_ID, 'keyDown', 'a', {});
    delete globalThis.FsbDebuggerSessions;
    check(asked === 1, 'Test 2b: the attach is not tried again');
    check(res.success === false && res.code === 'FOREIGN_EXTENSION_FRAME' && res.retryable === true,
      'Test 2b: the refusal keeps its code');
    check(counts.sendCommand === 0, 'Test 2b: no key is sent');
  }

  // === Test 3: unowned-tab detach ==========================================
  // Without a shared session owner, cleanup resets the standalone emulator.
  {
    const { chromeMock, counts } = makeChromeMock([{ ok: true }, { ok: true }]);
    globalThis.chrome = chromeMock;

    const emu = new KeyboardEmulator();
    const res = await emu.sendKeyEvent(TAB_ID, 'keyDown', 'a', {});
    check(res && res.success === true && emu.isAttachedTo(TAB_ID) === true, 'Test 3: initial op attaches successfully');

    await emu.detachDebugger(TAB_ID);
    check(counts.detach === 1, 'Test 3: detachDebugger detached the tab (post-op detach)');
    check(emu.isAttachedTo(TAB_ID) === false, 'Test 3: isAttachedTo is false after post-op detach (no persistent hold)');
    check(emu.attachPromise === null, 'Test 3: attachPromise cleared after detach');

    const attachBefore = counts.attach;
    const again = await emu.attachDebugger(TAB_ID);
    check(again === true && counts.attach === attachBefore + 1, 'Test 3: a following attach starts fresh (real attach call)');
  }

  // === Test 4: external detach reconcile (Tier 1c) =========================
  // A Chrome-initiated detach on the attached tab (via handleExternalDetach, wired to
  // chrome.debugger.onDetach in background.js) must reset emulator state.
  {
    const { chromeMock } = makeChromeMock([{ ok: true }]);
    globalThis.chrome = chromeMock;

    const emu = new KeyboardEmulator();
    await emu.attachDebugger(TAB_ID);
    check(emu.isAttachedTo(TAB_ID) === true, 'Test 4: attached before external detach');

    const otherReset = emu.handleExternalDetach(TAB_ID + 1);
    check(otherReset === false && emu.isAttachedTo(TAB_ID) === true, 'Test 4: external detach for a DIFFERENT tab is a no-op');

    const reset = emu.handleExternalDetach(TAB_ID);
    check(reset === true, 'Test 4: handleExternalDetach returns true for the attached tab');
    check(emu.isAttachedTo(TAB_ID) === false && emu.attachPromise === null, 'Test 4: emulator state reset after external detach');
  }

  {
    const { chromeMock, counts } = makeChromeMock([]);
    globalThis.chrome = chromeMock;
    globalThis.requireForegroundNativeInput = async () => {
      throw Object.assign(new Error('foreground required'), { code: 'TAB_NOT_FOREGROUND', retryable: true });
    };
    const result = await new KeyboardEmulator().typeText(TAB_ID, 'hello', 0);
    check(result.success === false && result.code === 'TAB_NOT_FOREGROUND', 'hidden keyboard typing returns the foreground refusal');
    check(counts.attach === 0 && counts.sendCommand === 0, 'hidden keyboard typing sends no native input or insertText fallback');
    delete globalThis.requireForegroundNativeInput;
  }

  {
    const { chromeMock, counts } = makeChromeMock([]);
    globalThis.chrome = chromeMock;
    let checks = 0;
    globalThis.requireForegroundNativeInput = async () => {
      if (++checks === 2) throw Object.assign(new Error('foreground lost'), { code: 'TAB_NOT_FOREGROUND' });
    };
    const result = await new KeyboardEmulator().typeText(TAB_ID, 'a', 0);
    check(result.success === false && result.mayHaveExecuted === true, 'losing foreground after keyDown preserves the uncertain outcome');
    check(counts.sendCommand === 1, 'a delivered key is never duplicated by the insertText fallback');
    delete globalThis.requireForegroundNativeInput;
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
})();
