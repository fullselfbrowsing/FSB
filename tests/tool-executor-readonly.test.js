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
// Flush promises and report
// -----------------------------------------------------------------------

// Use setTimeout to let all pending microtasks resolve before reporting.
setTimeout(() => {
  console.log('\n=== Results: ' + passed + ' passed, ' + failed + ' failed ===');
  process.exit(failed > 0 ? 1 : 0);
}, 50);
