'use strict';

/**
 * Regression coverage for upload_file MCP route tab resolution.
 *
 * Run: node tests/upload-file-route.test.js
 */

const assert = require('assert');
const path = require('path');

const REPO_ROOT = path.resolve(__dirname, '..');
const dispatcher = require(path.join(REPO_ROOT, 'extension', 'ws', 'mcp-tool-dispatcher.js'));

async function withUploadSpy(fn) {
  const previousUpload = globalThis.executeUploadFile;
  const calls = [];
  globalThis.executeUploadFile = async function executeUploadFile(tabId, selector, filePath, options) {
    calls.push({ tabId, selector, filePath, options });
    return {
      success: true,
      method: 'cdp_set_file_input',
      selector,
      file: path.basename(filePath)
    };
  };
  try {
    await fn(calls);
  } finally {
    if (previousUpload === undefined) delete globalThis.executeUploadFile;
    else globalThis.executeUploadFile = previousUpload;
  }
}

// The route's answer when the upload helper answers `answer`, or throws it
// when it is an Error; with `null` there is no helper at all.
async function failedUpload(answer) {
  const previousUpload = globalThis.executeUploadFile;
  if (answer === null) delete globalThis.executeUploadFile;
  else {
    globalThis.executeUploadFile = async () => {
      if (answer instanceof Error) throw answer;
      return answer;
    };
  }
  try {
    return await dispatch({ selector: '#upload', file_path: '/tmp/avatar.png', agentId: 'legacy:popup' }, { id: 7 });
  } finally {
    if (previousUpload === undefined) delete globalThis.executeUploadFile;
    else globalThis.executeUploadFile = previousUpload;
  }
}

async function dispatch(params, tab, payloadExtras = {}) {
  return dispatcher.dispatchMcpToolRoute({
    tool: 'upload_file',
    params,
    tab,
    payload: {
      tool: 'upload_file',
      agentId: params && params.agentId,
      params: params || {},
      ...payloadExtras
    }
  });
}

(async () => {
  console.log('\n--- upload_file route tab resolution ---');

  await withUploadSpy(async (calls) => {
    const result = await dispatch({
      selector: 'input[type=file]',
      file_path: '/tmp/report.pdf',
      agentId: 'legacy:popup'
    }, { id: 7 });

    assert.strictEqual(result.success, true, 'legacy-style route succeeds with tab.id fallback');
    assert.strictEqual(calls.length, 1, 'upload handler called once');
    assert.strictEqual(calls[0].tabId, 7, 'tab.id fallback is passed to executeUploadFile');
    assert.strictEqual(calls[0].selector, 'input[type=file]', 'selector forwarded');
    assert.strictEqual(calls[0].filePath, '/tmp/report.pdf', 'file_path forwarded');
    assert.strictEqual(calls[0].options.allowManagedScreenshot, false,
      'ordinary uploads receive no managed screenshot exception');
  });

  await withUploadSpy(async (calls) => {
    const result = await dispatch({
      selector: '#upload',
      file_path: '/Users/me/.fsb/screenshots/fsb-screenshot-1-550e8400-e29b-41d4-a716-446655440000.png',
      agentId: 'legacy:popup',
      managedScreenshotAttested: true
    }, { id: 7 }, { managedScreenshotAttested: true });

    assert.strictEqual(result.success, true, 'attested managed screenshot route succeeds');
    assert.strictEqual(calls[0].options.allowManagedScreenshot, true,
      'only the private top-level bridge marker enables the managed screenshot exception');
  });

  await withUploadSpy(async (calls) => {
    await dispatch({
      selector: '#upload',
      file_path: '/Users/me/.fsb/screenshots/fsb-screenshot-1-550e8400-e29b-41d4-a716-446655440000.png',
      agentId: 'legacy:popup',
      managedScreenshotAttested: true
    }, { id: 7 });

    assert.strictEqual(calls[0].options.allowManagedScreenshot, false,
      'a marker forged inside public tool params is ignored');
  });

  await withUploadSpy(async (calls) => {
    const result = await dispatch({
      selector: '#upload',
      file_path: '/tmp/avatar.png',
      tabId: 9,
      agentId: 'agent_a'
    }, { id: 7 });

    assert.strictEqual(result.success, true, 'explicit tabId route succeeds');
    assert.strictEqual(calls.length, 1, 'upload handler called once');
    assert.strictEqual(calls[0].tabId, 9, 'params.tabId wins over tab.id');
  });

  await withUploadSpy(async (calls) => {
    const result = await dispatch({
      selector: '#upload',
      file_path: '/tmp/avatar.png',
      agentId: 'legacy:popup'
    }, null);

    assert.strictEqual(result.success, false, 'missing params.tabId and tab.id fails');
    assert.strictEqual(result.errorCode, 'mcp_route_invalid_params', 'missing target returns invalid params');
    assert.strictEqual(result.error, 'upload_file requires a resolved tab', 'error message is unchanged');
    assert.strictEqual(calls.length, 0, 'upload handler is not called without a resolved tab');
  });

  console.log('\n--- upload_file names what failed ---');

  // What Chrome's debugger answers to DOM.setFileInputFiles while "Allow
  // access to file URLs" is off for the extension.
  const refused = await failedUpload({ success: false, error: 'upload_file failed: {"code":-32000,"message":"Not allowed"}' });
  assert.strictEqual(refused.success, false);
  assert.strictEqual(refused.errorCode, 'upload_not_allowed', 'the debugger\'s "Not allowed" is a refused file, not a missing route');
  assert.match(refused.error, /^upload_file failed: the browser refused to set the file \("Not allowed"\)/, 'the error says what the browser refused');
  assert.match(refused.error, /"Allow access to file URLs" setting is off for FSB/, 'and why');
  // An older MCP server shows the error and drops the hint.
  assert.match(refused.error, /a retry cannot work until the user turns it on/, 'and that a retry will not help');
  assert.match(refused.recoveryHint, /chrome:\/\/extensions.*Details under FSB.*"Allow access to file URLs"/, 'the hint says where to allow it');
  assert.strictEqual(refused.tool, 'upload_file');

  const denied = await failedUpload({
    success: false,
    error: 'upload_file blocked: the path matches a sensitive-path denylist rule (ssh-key); uploading secrets is not permitted',
    reason: 'ssh-key'
  });
  assert.strictEqual(denied.errorCode, 'mcp_route_invalid_params', 'a path FSB will not upload is the caller\'s argument to correct');
  assert.strictEqual(denied.reason, 'ssh-key', 'the reason is passed on');
  assert.match(denied.error, /^upload_file blocked: the path matches/, 'with the helper\'s own words');

  const relative = await failedUpload({
    success: false,
    error: 'upload_file requires an ABSOLUTE file path (relative or ~ paths cannot be resolved by the browser)'
  });
  assert.strictEqual(relative.errorCode, 'mcp_route_invalid_params', 'so is a path that is not absolute');

  const busy = await failedUpload({ success: false, error: 'Another operation holds the debugger.', code: 'SCREENSHOT_DEBUGGER_BUSY', retryable: true });
  assert.strictEqual(busy.errorCode, 'SCREENSHOT_DEBUGGER_BUSY', 'a code the helper set is kept');
  assert.strictEqual(busy.error, 'Another operation holds the debugger.');

  const closed = await failedUpload({ success: false, error: 'upload_file failed: No tab with given id 7.' });
  assert.strictEqual(closed.errorCode, 'tab_unavailable', 'a tab that closed under the upload is a tab that is gone');
  assert.match(closed.recoveryHint, /list_tabs.*open_tab/);

  const missed = await failedUpload({ success: false, error: 'upload_file failed: no element matched selector: #upload' });
  assert.strictEqual(missed.errorCode, 'tool_failed', 'any other failure is the tool\'s');
  assert.strictEqual(missed.error, 'upload_file failed: no element matched selector: #upload', 'with the helper\'s own words');
  assert.match(missed.recoveryHint, /read_page or get_dom_snapshot/, 'and a hint to check the selector');

  const notAnInput = await failedUpload({
    success: false,
    error: 'upload_file failed: selector did not resolve to an <input type="file"> (or a container holding one): #upload'
  });
  assert.match(notAnInput.recoveryHint, /read_page or get_dom_snapshot/, 'an element that is no file input gets the same hint');

  // executeUploadFile quotes the caller's selector in both of these, and a
  // selector may hold the debugger's own words. Only the debugger's whole
  // answer says that the browser's file access setting is off.
  const hostileSelectors = [
    'input[title=\'"message":"Not allowed"\']',
    'input[title=\'{"code":-32000,"message":"Not allowed"}\']',
    '{"code":-32000,"message":"Not allowed"}'
  ];
  for (const selector of hostileSelectors) {
    for (const said of [
      'upload_file failed: no element matched selector: ' + selector,
      'upload_file failed: selector did not resolve to an <input type="file"> (or a container holding one): ' + selector
    ]) {
      const quoted = await failedUpload({ success: false, error: said });
      assert.strictEqual(quoted.errorCode, 'tool_failed', 'a selector that holds the debugger\'s words is still a selector that matched nothing');
      assert.strictEqual(quoted.error, said, 'with the helper\'s own words');
      assert.match(quoted.recoveryHint, /read_page or get_dom_snapshot/, 'and the hint to check the selector');
      assert.doesNotMatch(quoted.recoveryHint, /Allow access to file URLs/, 'never the hint to change a browser setting');
    }
  }
  for (const said of [
    'upload_file failed: {"code":-32000,"message":"Not allowed"} ',
    'upload_file failed: {"code":-32000,"message":"Not allowed"}: #upload',
    'upload_file failed: x {"code":-32000,"message":"Not allowed"}',
    '{"code":-32000,"message":"Not allowed"}'
  ]) {
    const partial = await failedUpload({ success: false, error: said });
    assert.strictEqual(partial.errorCode, 'tool_failed', 'the debugger\'s answer with anything around it is not the debugger\'s answer');
  }

  const thrown = await failedUpload(new Error('The debugger went away'));
  assert.strictEqual(thrown.errorCode, 'tool_failed', 'a helper that throws fails the tool');
  assert.strictEqual(thrown.error, 'upload_file failed: The debugger went away');
  assert.doesNotMatch(thrown.recoveryHint, /selector/, 'a failure that is not about the selector does not blame it');
  assert.match(thrown.recoveryHint, /Retry once/);

  const bare = await failedUpload({ success: false, error: 'No tab ID available' });
  assert.strictEqual(bare.errorCode, 'tool_failed');
  assert.strictEqual(bare.error, 'upload_file failed: No tab ID available', 'a bare message is said to be the tool\'s failure');

  for (const answer of [refused, denied, relative, busy, closed, missed, notAnInput, thrown, bare]) {
    assert.notStrictEqual(answer.errorCode, 'mcp_route_unavailable', 'no failed upload reads as a missing route');
  }

  // Only a worker without the upload helper has no route.
  const absent = await failedUpload(null);
  assert.strictEqual(absent.errorCode, 'mcp_route_unavailable', 'a missing upload helper is still a missing route');

  console.log('upload_file route tab resolution: PASS');
})().catch((err) => {
  console.error('upload_file route tab resolution: FAIL');
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
});
