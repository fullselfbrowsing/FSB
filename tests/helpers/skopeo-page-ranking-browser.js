'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const profiles = require('../../extension/catalog/skopeo-profile-index.generated.js');
const projector = require('../../extension/utils/skopeo-capability-projector.js');

module.exports = async function testPageRanking(cdp) {
  const url = 'https://en.wikipedia.org/wiki/Main_Page';
  const projection = projector.createProjection({ url, generation: 1, tabId: 1 }, profiles);
  const { targetId } = await cdp.command('Target.createTarget', { url: 'about:blank' });
  try {
    const { sessionId } = await cdp.command('Target.attachToTarget', { targetId, flatten: true });
    const send = (method, params = {}) => cdp.command(method, params, sessionId);
    async function evaluate(expression) {
      const value = await send('Runtime.evaluate', { expression, returnByValue: true });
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

    const extensionRoot = path.resolve(__dirname, '../../extension');
    const background = fs.readFileSync(path.join(extensionRoot, 'background.js'), 'utf8');
    const list = background.match(/const SKOPEO_INJECTION_FILES = Object\.freeze\(\[([^\]]+)\]/)[1];
    await evaluate(`window.sentActions = [];
      window.chrome.runtime = {
        id: 'skopeo-test', onMessage: { addListener(fn) { window.receive = fn; }, removeListener() {} },
        sendMessage(message) { sentActions.push(message.action); return Promise.resolve(null); }
      };
      window.deliver = (action, fields = {}) => {
        let result;
        receive({ action, generation: 1, ...fields }, { id: chrome.runtime.id }, reply => { result = reply; });
        return result;
      };`);
    for (const [, file] of list.matchAll(/'([^']+)'/g)) {
      await evaluate(fs.readFileSync(path.join(extensionRoot, file), 'utf8'));
    }
    assert.equal(await evaluate(`deliver('skopeo:configure', { projection: ${JSON.stringify(projection)} })`), true);
    assert.equal(await evaluate("deliver('skopeo:prepare')"), true);
    assert.equal(await evaluate("deliver('skopeo:commit')"), true);

    const { root } = await send('DOM.getDocument');
    const host = await send('DOM.querySelector', { nodeId: root.nodeId, selector: '[data-skopeo-generation="1"]' });
    const { node } = await send('DOM.describeNode', { nodeId: host.nodeId, pierce: true });
    const { nodeIds: [shadowRoot] } = await send('DOM.pushNodesByBackendIdsToFrontend', {
      backendNodeIds: [node.shadowRoots[0].backendNodeId]
    });

    async function openAndCheck(firstSlug) {
      const query = selector => send('DOM.querySelector', { nodeId: shadowRoot, selector });
      const opener = await query('.skopeo-lens-open');
      const box = await send('DOM.getBoxModel', { nodeId: opener.nodeId });
      const [left, top, , , right, bottom] = box.model.content;
      const mouse = { x: (left + right) / 2, y: (top + bottom) / 2, button: 'left', clickCount: 1 };
      const before = await evaluate('sentActions.slice()');
      await send('Input.dispatchMouseEvent', { ...mouse, type: 'mousePressed' });
      await send('Input.dispatchMouseEvent', { ...mouse, type: 'mouseReleased' });
      const first = await query('[data-skopeo-capability]');
      const primary = await query('.skopeo-ready-primary[data-skopeo-capability="' + firstSlug + '"]');
      assert.ok(first.nodeId, 'the panel displays at least one action');
      assert.equal(primary.nodeId, first.nodeId, firstSlug + ' is first and primary');
      const firstBox = await send('DOM.getBoxModel', { nodeId: first.nodeId });
      assert.ok(firstBox.model.width > 0 && firstBox.model.height > 0, 'first action is visible');
      assert.deepEqual(await evaluate('sentActions'), before, 'opening the panel does not dispatch an action');
    }

    await openAndCheck('wikipedia.get_featured_content');
    await evaluate("history.pushState(null, '', '/unmatched')");
    assert.ok(await evaluate("deliver('skopeo:route-change', { url: location.href })"));
    await openAndCheck('wikipedia.compare_revisions');
    console.log('skopeo-browser-contract: page ranking and navigation PASS');
  } finally {
    await cdp.command('Target.closeTarget', { targetId });
  }
};
