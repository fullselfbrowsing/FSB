'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const attachments = require('../extension/ai/screenshot-attachments.js');
const {
  UniversalProvider,
  estimateRequestTextCharacters,
  requestContainsImageData,
} = require('../extension/ai/universal-provider.js');

function toolResult(captureId, bytes = 20) {
  return {
    success: true,
    hadEffect: false,
    result: {
      success: true,
      image_data: 'aGVsbG8=',
      mime_type: 'image/png',
      metadata: {
        capture_id: captureId,
        output_width: 100,
        output_height: 50,
        byte_length: bytes,
        duration_ms: 12,
        warnings: [],
      },
    },
  };
}

test('base64 is stripped immediately and retained only in the session memory map', () => {
  const result = attachments.storeToolResult('strip-session', 'call-1', 'capture_screenshot', toolResult('cap-1'));
  assert.equal(JSON.stringify(result).includes('aGVsbG8='), false);
  assert.equal(result.result.metadata.delivery_status, 'pending_model_delivery');
  assert.equal(attachments.pending('strip-session')[0].data, 'aGVsbG8=');
});

test('delivery, rejection, and worker-eviction outcomes update only sanitized metadata', () => {
  const deliveredSession = 'delivered-session';
  const delivered = attachments.storeToolResult(deliveredSession, 'd1', 'capture_screenshot', toolResult('cap-delivered'));
  const deliveredMessages = [{ role: 'tool', content: JSON.stringify(delivered) }];
  attachments.markDelivered(deliveredSession, deliveredMessages);
  assert.match(deliveredMessages[0].content, /delivered_to_model/);
  assert.equal(attachments.pending(deliveredSession).length, 0);

  const rejectedSession = 'rejected-session';
  const rejected = attachments.storeToolResult(rejectedSession, 'r1', 'capture_screenshot', toolResult('cap-rejected'));
  const rejectedMessages = [{ role: 'tool', content: JSON.stringify(rejected) }];
  attachments.markRejected(rejectedSession, rejectedMessages, 'MODEL_IMAGE_INPUT_UNSUPPORTED');
  assert.match(rejectedMessages[0].content, /MODEL_IMAGE_INPUT_UNSUPPORTED/);

  const orphan = toolResult('cap-orphan');
  delete orphan.result.image_data;
  orphan.result.metadata.delivery_status = 'pending_model_delivery';
  const orphanMessages = [{ role: 'tool', content: JSON.stringify(orphan) }];
  assert.deepEqual(attachments.expireOrphans('restored-session', orphanMessages), ['cap-orphan']);
  assert.match(orphanMessages[0].content, /SCREENSHOT_ATTACHMENT_EXPIRED/);

  const terminalSession = 'terminal-session';
  attachments.storeToolResult(terminalSession, 't1', 'capture_screenshot', toolResult('cap-terminal'));
  assert.equal(attachments.discard(terminalSession).length, 1);
  assert.equal(attachments.pending(terminalSession).length, 0);
});

test('only likely 400/413/415/422 image rejections trigger text-only fallback', () => {
  assert.equal(attachments.classifyImageRejection({ status: 413, message: 'payload too large' }), 'MODEL_IMAGE_INPUT_TOO_LARGE');
  assert.equal(attachments.classifyImageRejection({ status: 400, message: 'image_url is not supported' }), 'MODEL_IMAGE_INPUT_UNSUPPORTED');
  assert.equal(attachments.classifyImageRejection({ status: 422, message: 'invalid image dimensions' }), 'MODEL_IMAGE_INPUT_TOO_LARGE');
  assert.equal(attachments.classifyImageRejection({ status: 400, message: 'invalid tool schema' }), null);
  assert.equal(attachments.classifyImageRejection({ status: 400, message: 'image request has invalid API key' }), null);
  assert.equal(attachments.classifyImageRejection({ status: 401, message: 'image auth failed' }), null);
  assert.equal(attachments.classifyImageRejection({ status: 429, message: 'image rate limit' }), null);
  assert.equal(attachments.classifyImageRejection({ status: 500, message: 'image server error' }), null);
});

test('autopilot enforces four screenshots and 25 MiB per model turn', () => {
  const countSession = 'count-limit-session';
  for (let index = 0; index < 4; index += 1) {
    const stored = attachments.storeToolResult(
      countSession,
      `count-${index}`,
      'capture_screenshot',
      toolResult(`cap-count-${index}`),
    );
    assert.equal(stored.success, true);
  }
  assert.equal(attachments.canCapture(countSession), false);
  attachments.discard(countSession);

  const byteSession = 'byte-limit-session';
  const first = attachments.storeToolResult(
    byteSession,
    'bytes-1',
    'capture_screenshot',
    toolResult('cap-bytes-1', 13 * 1024 * 1024),
  );
  const second = attachments.storeToolResult(
    byteSession,
    'bytes-2',
    'capture_screenshot',
    toolResult('cap-bytes-2', 13 * 1024 * 1024),
  );
  assert.equal(first.success, true);
  assert.equal(second.success, false);
  assert.equal(second.result.code, 'SCREENSHOT_TOO_LARGE');
  assert.equal(JSON.stringify(second).includes('aGVsbG8='), false);
  attachments.discard(byteSession);
});

test('binary-aware timeout estimation ignores base64 pixels', () => {
  const short = { messages: [{ role: 'user', content: [{ type: 'text', text: 'inspect' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } }] }] };
  const huge = { messages: [{ role: 'user', content: [{ type: 'text', text: 'inspect' }, { type: 'image_url', image_url: { url: `data:image/png;base64,${'A'.repeat(2_000_000)}` } }] }] };
  assert.equal(estimateRequestTextCharacters(short), estimateRequestTextCharacters(huge));

  const tinyInline = { parts: [{ inlineData: { mimeType: 'image/png', data: 'AAAA' } }] };
  const hugeInline = { parts: [{ inlineData: { mimeType: 'image/png', data: 'A'.repeat(2_000_000) } }] };
  assert.equal(estimateRequestTextCharacters(tinyInline), estimateRequestTextCharacters(hugeInline));
  assert.equal(requestContainsImageData(huge), true);
  assert.equal(requestContainsImageData(hugeInline), true);
});

test('provider parameter recovery never resends an image-bearing rejection', async () => {
  const provider = new UniversalProvider({
    modelName: 'vision-test',
    modelProvider: 'openai',
    apiKey: 'test-key',
  });
  let requests = 0;
  provider.fetchWithTimeout = async () => {
    requests += 1;
    return {
      ok: false,
      status: 400,
      async text() { return 'image_url is not supported'; },
    };
  };
  await assert.rejects(
    provider.sendRequest({
      model: 'vision-test',
      messages: [{
        role: 'user',
        content: [{ type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } }],
      }],
    }),
    (error) => error.status === 400,
  );
  assert.equal(requests, 1);
});
