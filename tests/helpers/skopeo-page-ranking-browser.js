'use strict';

const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');

async function waitFor(read, label) {
  const deadline = Date.now() + 10000;
  do {
    const value = await read();
    if (value) return value;
    await delay(50);
  } while (Date.now() < deadline);
  assert.fail('timed out waiting for ' + label);
}

module.exports = async function testPageRanking(cdp, extensionId) {
  const url = 'https://en.wikipedia.org/wiki/Main_Page';
  const { targetId } = await cdp.command('Target.createTarget', { url: 'about:blank' });
  try {
    const { sessionId } = await cdp.command('Target.attachToTarget', { targetId, flatten: true });
    const send = (method, params = {}) => cdp.command(method, params, sessionId);
    async function evaluate(expression, session = sessionId) {
      const value = await cdp.command('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, session);
      assert.equal(value.exceptionDetails, undefined, value.exceptionDetails?.exception?.description);
      return value.result.value;
    }

    // Fulfill navigation locally so the runtime sees an admitted HTTPS origin.
    await send('Page.enable');
    await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
    const paused = cdp.nextEvent('Fetch.requestPaused', sessionId);
    const loaded = cdp.nextEvent('Page.loadEventFired', sessionId);
    const navigation = send('Page.navigate', { url });
    const request = await paused;
    assert.equal(request.request.url, url);
    await send('Fetch.fulfillRequest', {
      requestId: request.requestId, responseCode: 200,
      responseHeaders: [{ name: 'Content-Type', value: 'text/html' }],
      body: Buffer.from('<!doctype html><link rel="icon" href="data:,"><body></body>').toString('base64')
    });
    await Promise.all([navigation, loaded]);
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1200, height: 900, deviceScaleFactor: 1, mobile: false
    });

    const worker = await waitFor(async () => {
      const { targetInfos } = await cdp.command('Target.getTargets');
      return targetInfos.find(target => target.type === 'service_worker' &&
        target.url === 'chrome-extension://' + extensionId + '/background.js');
    }, 'the extension service worker');
    const { sessionId: workerSession } = await cdp.command('Target.attachToTarget', {
      targetId: worker.targetId, flatten: true
    });
    const inWorker = expression => evaluate(expression, workerSession);
    await waitFor(() => inWorker("typeof FSBSkopeoController !== 'undefined'"), 'the Skopeo controller');
    const tabId = await inWorker(`chrome.tabs.query({url: ${JSON.stringify(url)}}).then(tabs => tabs[0].id)`);
    await inWorker(`self.rankingActions = [];
      chrome.runtime.onMessage.addListener(message => {
        if (['skopeo:read-invoke', 'skopeo:consequence-open', 'skopeo:consequence-confirm'].includes(message.action)) {
          rankingActions.push(message.action);
        }
      });`);
    const start = await inWorker(`FSBSkopeoController.toggleTab(${tabId})`);
    assert.ok(start.success, JSON.stringify(start));
    await waitFor(async () => (await inWorker(`FSBSkopeoController.getStatus(${tabId})`)).status === 'active',
      'the active Skopeo session');

    const { root } = await send('DOM.getDocument');
    const host = await send('DOM.querySelector', { nodeId: root.nodeId, selector: '[data-skopeo-generation]' });
    const { node } = await send('DOM.describeNode', { nodeId: host.nodeId, pierce: true });
    const { nodeIds: [shadowRoot] } = await send('DOM.pushNodesByBackendIdsToFrontend', {
      backendNodeIds: [node.shadowRoots[0].backendNodeId]
    });

    async function openAndCheck(firstSlug) {
      const query = selector => send('DOM.querySelector', { nodeId: shadowRoot, selector });
      const opener = await waitFor(async () => {
        const node = await query('.skopeo-lens-open');
        return node.nodeId && node;
      }, 'the ambient opener');
      const box = await send('DOM.getBoxModel', { nodeId: opener.nodeId });
      const [left, top, , , right, bottom] = box.model.content;
      const mouse = { x: (left + right) / 2, y: (top + bottom) / 2, button: 'left', clickCount: 1 };
      await send('Input.dispatchMouseEvent', { ...mouse, type: 'mousePressed' });
      await send('Input.dispatchMouseEvent', { ...mouse, type: 'mouseReleased' });
      const first = await query('[data-skopeo-capability]');
      const primary = await query('.skopeo-ready-primary[data-skopeo-capability="' + firstSlug + '"]');
      assert.ok(first.nodeId, 'the panel displays at least one action');
      assert.equal(primary.nodeId, first.nodeId, firstSlug + ' is first and primary');
      const firstBox = await send('DOM.getBoxModel', { nodeId: first.nodeId });
      assert.ok(firstBox.model.width > 0 && firstBox.model.height > 0, 'first action is visible');
      assert.deepEqual(await inWorker('rankingActions'), [], 'opening the panel does not dispatch an action');
    }

    await openAndCheck('wikipedia.get_featured_content');
    await evaluate("history.pushState(null, '', '/unmatched')");
    await openAndCheck('wikipedia.compare_revisions');
    console.log('skopeo-browser-contract: page ranking and navigation PASS');
  } finally {
    await cdp.command('Target.closeTarget', { targetId });
  }
};
