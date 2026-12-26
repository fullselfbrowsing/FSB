/**
 * Regression tests for ai/tool-executor.js hadEffect semantics.
 *
 * These tests guard the fix for a hallucination loop observed in
 * session_1775947916398 (96 iterations, 0 clicks, 0 type_texts). Root cause:
 * executeContentTool and executeCdpTool were blanket-setting
 * hadEffect = success, causing read-only tools like read_page / get_text /
 * get_attribute to report hadEffect: true on success. That defeated the
 * old loop's detectStuck (ai/agent-loop.js, since removed), which reset its
 * no-change counter whenever ANY tool in a turn reported hadEffect === true,
 * letting the model spin in a report_progress -> read_page loop.
 *
 * The fix: derive hadEffect from tool._readOnly (set in tool-definitions.js)
 * so read-only tools report hadEffect: false even on success.
 *
 * Run: node tests/tool-executor-readonly.test.js
 */

'use strict';

// Stub the chrome global BEFORE loading tool-executor, which will reference
// it via chrome.tabs.sendMessage in executeContentTool.
let sendMessageStub = null;
global.chrome = {
  tabs: {
    sendMessage: (...args) => sendMessageStub(...args),
    get: async () => ({ url: 'https://example.com' })
  }
};

const { executeTool } = require('../extension/ai/tool-executor.js');

let passed = 0;
let failed = 0;

function assert(cond, msg) {
  if (cond) {
    passed++;
    console.log('  PASS:', msg);
  } else {
    failed++;
    console.error('  FAIL:', msg);
  }
}

function assertEqual(actual, expected, msg) {
  assert(actual === expected, msg + ' (expected: ' + JSON.stringify(expected) + ', got: ' + JSON.stringify(actual) + ')');
}

// -----------------------------------------------------------------------
// Read-only content tools must report hadEffect: false on success
// -----------------------------------------------------------------------

console.log('\n--- read_page reports hadEffect: false on success ---');
{
  sendMessageStub = async () => ({ success: true, text: 'hello world', charCount: 11 });
  executeTool('read_page', {}, 1).then(result => {
    assertEqual(result.success, true, 'read_page success');
    assertEqual(result.hadEffect, false, 'read_page hadEffect is false (read-only)');
  });
}

console.log('\n--- get_text reports hadEffect: false on success ---');
{
  sendMessageStub = async () => ({ success: true, text: 'button label' });
  executeTool('get_text', { selector: '#btn' }, 1).then(result => {
    assertEqual(result.success, true, 'get_text success');
    assertEqual(result.hadEffect, false, 'get_text hadEffect is false (read-only)');
  });
}

console.log('\n--- get_attribute reports hadEffect: false on success ---');
{
  sendMessageStub = async () => ({ success: true, value: 'https://x.com' });
  executeTool('get_attribute', { selector: 'a', attribute: 'href' }, 1).then(result => {
    assertEqual(result.success, true, 'get_attribute success');
    assertEqual(result.hadEffect, false, 'get_attribute hadEffect is false (read-only)');
  });
}

console.log('\n--- report_progress without session_token reports hadEffect: false ---');
{
  executeTool(
    'report_progress',
    { message: 'Planning the next step' },
    1,
    {
      dataHandler: async () => ({ success: true, hadEffect: false, message: 'Planning the next step' })
    }
  ).then(result => {
    assertEqual(result.success, true, 'report_progress success');
    assertEqual(result.hadEffect, false, 'report_progress hadEffect is false without session_token');
  });
}

// -----------------------------------------------------------------------
// Mutating content tools must still report hadEffect: true on success
// -----------------------------------------------------------------------

console.log('\n--- click reports hadEffect: true on success ---');
{
  sendMessageStub = async () => ({ success: true });
  executeTool('click', { selector: '#btn' }, 1).then(result => {
    assertEqual(result.success, true, 'click success');
    assertEqual(result.hadEffect, true, 'click hadEffect is true (mutating)');
  });
}

console.log('\n--- type_text reports hadEffect: true on success ---');
{
  sendMessageStub = async () => ({ success: true });
  executeTool('type_text', { selector: '#in', text: 'hi' }, 1).then(result => {
    assertEqual(result.success, true, 'type_text success');
    assertEqual(result.hadEffect, true, 'type_text hadEffect is true (mutating)');
  });
}

// -----------------------------------------------------------------------
// Failed tools must report hadEffect: false regardless of _readOnly
// -----------------------------------------------------------------------

console.log('\n--- failed click reports hadEffect: false ---');
{
  sendMessageStub = async () => ({ success: false, error: 'element not found' });
  executeTool('click', { selector: '#missing' }, 1).then(result => {
    assertEqual(result.success, false, 'click failure');
    assertEqual(result.hadEffect, false, 'failed click hadEffect is false');
  });
}

console.log('\n--- failed read_page reports hadEffect: false ---');
{
  sendMessageStub = async () => ({ success: false, error: 'page not ready' });
  executeTool('read_page', {}, 1).then(result => {
    assertEqual(result.success, false, 'read_page failure');
    assertEqual(result.hadEffect, false, 'failed read_page hadEffect is false');
  });
}

// The detectStuck and checkSafetyBreakers checks that followed drove the old
// loop's stuck detector (ai/agent-loop.js). That loop is gone; the new loop
// has no stuck stops, and the classified outcome it records is covered by
// tests/agent-loop-pi-e2e.test.js.

// -----------------------------------------------------------------------
// Safari: an action that opens a page, and an empty answer
// -----------------------------------------------------------------------

// Safari leaves the message pending when its page goes away and sometimes
// answers it with nothing, so there an action goes through background.js
// sendMessageWithRetry (tests/hung-page-recovery.test.js has the two together).
async function checkSafariSends() {
  const direct = [];
  const sent = [];
  let answer;
  sendMessageStub = async (tabId, message) => { direct.push([tabId, message]); return { success: true }; };
  global.sendMessageWithRetry = async (tabId, message) => { sent.push([tabId, message]); return answer; };

  console.log('\n--- Chrome sends an action to the page directly ---');
  for (const platform of [undefined, { id: 'chrome', caps: {} }]) {
    global.FsbPlatform = platform;
    await executeTool('click', { selector: '#a' }, 4);
  }
  assertEqual(direct.length, 2, 'both sent with chrome.tabs.sendMessage');
  assertEqual(JSON.stringify(direct[1]), '[4,{"action":"executeAction","tool":"click","params":{"selector":"#a"}}]', 'the message is unchanged');
  assertEqual(sent.length, 0, 'none through sendMessageWithRetry');

  console.log('\n--- Safari sends it through sendMessageWithRetry, with the loop\'s deadline ---');
  global.FsbPlatform = { id: 'safari', caps: { trustedInput: false }, CDP_DOM_FALLBACKS: { cdpInsertText: 'domInsertTextAt' } };
  const before = Date.now();
  answer = { success: true, clicked: '#a' };
  const clicked = await executeTool('click', { selector: '#a' }, 4);
  assertEqual(clicked.hadEffect, true, 'the answer is read as before');
  const wait = sent[0][1]._fsbDeadlineAt - before;
  assert(wait >= 150000 && wait < 160000, 'the deadline is the 150 s the loop waits');
  await executeTool('insert_text', { text: 'x' }, 4);
  assertEqual(sent[1][1].tool, 'domInsertTextAt', 'the page-event fallback of a debugger tool goes the same way');
  assertEqual(direct.length, 2, 'nothing is sent directly');

  console.log('\n--- Safari: a closed connection keeps its unknown outcome ---');
  answer = { success: false, outcome: 'unknown', mayHaveExecuted: true, error: 'The action may have run before the content-script connection closed.' };
  const closed = await executeTool('click', { selector: '#a' }, 4);
  assertEqual(closed.success, false, 'not a success');
  assertEqual(closed.result.mayHaveExecuted, true, 'and not a known failure either');

  console.log('\n--- Safari: an empty answer says so ---');
  answer = undefined;
  const empty = await executeTool('click', { selector: '#a' }, 4);
  assertEqual(empty.success, false, 'an empty answer to a click is no success');
  assertEqual(empty.result && empty.result.outcome, 'unknown', 'its outcome is unknown');
  assertEqual(empty.result && empty.result.mayHaveExecuted, true, 'the click may have run');
  assert(/answered with nothing/.test(empty.error || ''), 'the model is told what happened');
  const emptyRead = await executeTool('read_page', {}, 4);
  assertEqual(emptyRead.success, false, 'an empty read is no success');
  assertEqual(emptyRead.result && emptyRead.result.outcome, 'failed', 'a read is a plain failure');
  assertEqual(emptyRead.result && emptyRead.result.mayHaveExecuted, false, 'a read changes nothing');

  delete global.FsbPlatform;
  delete global.sendMessageWithRetry;
}

// -----------------------------------------------------------------------
// Flush promises and report
// -----------------------------------------------------------------------

// Use setTimeout to let all pending microtasks resolve before reporting.
setTimeout(async () => {
  try {
    await checkSafariSends();
  } catch (error) {
    assert(false, 'the Safari checks ran to their end: ' + (error && error.stack || error));
  }
  console.log('\n=== Results: ' + passed + ' passed, ' + failed + ' failed ===');
  process.exit(failed > 0 ? 1 : 0);
}, 50);
