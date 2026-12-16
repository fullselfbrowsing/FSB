'use strict';

/**
 * Waiting for a sleeping Safari.
 *
 * Safari ends an idle extension's background worker within a minute of each
 * wake, so FSB in Safari is often away when an agent's call arrives. This
 * locks:
 *   1. the hub remembers a Safari that went quiet (not one turned away by
 *      policy, not Chrome), tells its relays, and forgets it when it is back;
 *   2. the record on disk (mcp/src/browser-presence.ts), so a server that has
 *      just started knows Safari was here, and a bridge that was not asked to
 *      keep it never touches it;
 *   3. a call that needs a sleeping Safari waits for it and then goes on, on
 *      the hub and through a relay;
 *   4. a wait that runs out fails with the usual code and a Safari hint, and
 *      the next call for it fails at once until it is seen again;
 *   5. the wait sits in front of the task queue, so another session's call to
 *      another browser is not held up;
 *   6. a cancelled call stops waiting and never runs its tool;
 *   7. no wait for Chrome, for a Safari never seen, or for list_browsers,
 *      which lists the sleeping Safari apart from the attached browsers;
 *   8. progress notifications while waiting.
 *
 * Needs `npm --prefix mcp run build` first: it loads mcp/build.
 *
 * Run: node tests/mcp-browser-wake.test.js
 */

const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');
const WebSocket = require(path.join(ROOT, 'mcp', 'node_modules', 'ws'));

// The bridge journals transport events under HOME, and list_browsers would
// read this machine's browser profiles: both are kept off the real machine.
const TEMP_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'fsb-browser-wake-'));
process.env.HOME = TEMP_HOME;
process.env.USERPROFILE = TEMP_HOME;
process.env.FSB_PROFILE_NAMES = '0';

const SAFARI_ORIGIN = 'safari-web-extension://7A1B2C3D-4E5F-4061-8273-94A5B6C7D8E9';
const CHROME_ORIGIN = 'chrome-extension://wake-test-chrome';
const SAFARI_KEY = 'safari-legacy';
const CHROME_KEY = 'chrome-legacy-waketest';

let passed = 0;
let failed = 0;
function check(cond, msg) {
  if (cond) { passed++; console.log('  PASS:', msg); }
  else { failed++; console.error('  FAIL:', msg); }
}
function checkEqual(actual, expected, msg) {
  check(actual === expected, `${msg} (expected: ${JSON.stringify(expected)}, got: ${JSON.stringify(actual)})`);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(predicate, label, timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return true;
    await sleep(10);
  }
  throw new Error(`${label} did not become true within ${timeoutMs}ms`);
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

/**
 * An extension in one browser: it answers every request. agent:register gets
 * an agent id; anything else gets one tab.
 */
function attachBrowser(port, origin) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}`, { headers: { Origin: origin } });
    const received = [];
    socket.on('message', (data) => {
      const frame = JSON.parse(data.toString());
      received.push(frame);
      if (typeof frame.id !== 'string') return;
      const payload = frame.type === 'agent:register'
        ? { success: true, agentId: `agent_${origin.startsWith('safari') ? 'safari' : 'chrome'}_${received.length}`, ownershipTokens: {} }
        : { success: true, tabs: [{ id: 7, title: 'Example' }], activeTabId: 7 };
      socket.send(JSON.stringify({ id: frame.id, type: 'mcp:result', payload }));
    });
    socket.once('open', () => resolve({
      socket,
      received,
      requests: (type) => received.filter((frame) => typeof frame.id === 'string' && (!type || frame.type === type)),
    }));
    socket.once('error', reject);
  });
}

function closeSocket(socket, code) {
  return new Promise((resolve) => {
    if (socket.readyState === WebSocket.CLOSED) return resolve();
    socket.once('close', () => resolve());
    if (code) socket.close(code);
    else socket.close();
  });
}

function keysOf(bridge) {
  return (bridge.browserRoster || []).map((entry) => entry.key).sort().join(',');
}

function textOf(result) {
  return ((result && result.content) || []).map((part) => (part && part.text) || '').join('\n');
}

async function main() {
  const sdk = (p) => pathToFileURL(path.join(ROOT, 'mcp', 'node_modules', '@modelcontextprotocol', 'sdk', 'dist', 'esm', p)).href;
  const build = (p) => pathToFileURL(path.join(ROOT, 'mcp', 'build', p)).href;
  const [{ Client }, { InMemoryTransport }, { createRuntime }, { WebSocketBridge }, presenceModule, wake, { TaskQueue }, inventory, { AgentScope }] =
    await Promise.all([
      import(sdk('client/index.js')),
      import(sdk('inMemory.js')),
      import(build('runtime.js')),
      import(build('bridge.js')),
      import(build('browser-presence.js')),
      import(build('browser-wake.js')),
      import(build('queue.js')),
      import(build('client-inventory.js')),
      import(build('agent-scope.js')),
    ]);
  const { BrowserPresence, parseSightings, BROWSER_PRESENCE_FILENAME } = presenceModule;
  // agent:register reads the client inventory: answer it without probing this machine.
  inventory.__configureClientInventoryForTests({
    platforms: { 'claude-code': {}, opencode: {}, codex: {} },
    now: () => 1_800_000_000_000,
    execFile: (_file, _args, _options, callback) => {
      callback(Object.assign(new Error('not installed'), { code: 'ENOENT' }), '', '');
    },
  });

  const bridges = [];
  const sockets = [];
  const sessions = [];
  async function startHub(instanceId, port) {
    const hub = new WebSocketBridge({
      port,
      host: '127.0.0.1',
      instanceId,
      handshakeTimeoutMs: 100,
      extensionIdentifyTimeoutMs: 0,
      promotionJitterMs: 1,
      maxReconnectDelayMs: 100,
    });
    bridges.push(hub);
    await hub.connect();
    return hub;
  }
  async function browser(port, origin) {
    const attached = await attachBrowser(port, origin);
    sockets.push(attached.socket);
    return attached;
  }
  async function openSession(bridge, options = {}) {
    const runtime = createRuntime({ bridge, ...options });
    const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
    await runtime.server.connect(serverSide);
    const client = new Client({ name: 'browser-wake-test', version: '1.0.0' });
    await client.connect(clientSide);
    const session = {
      runtime,
      client,
      call: (name, args = {}, requestOptions = {}) => client.callTool({ name, arguments: args }, undefined, requestOptions),
      close: async () => {
        try { await client.close(); } catch (_e) { /* already closed */ }
        try { await runtime.server.close(); } catch (_e) { /* already closed */ }
      },
    };
    sessions.push(session);
    return session;
  }
  async function timed(promise) {
    const started = Date.now();
    const result = await promise;
    return { result, ms: Date.now() - started };
  }

  try {
    console.log('\n=== 1. the hub remembers a Safari that went quiet, and tells its relays ===');
    {
      const port = await getFreePort();
      const record = fs.mkdtempSync(path.join(os.tmpdir(), 'fsb-wake-record-'));
      const hub = await startHub('wake-hub-1', port);
      hub.rememberBrowsers(record);
      const relay = new WebSocketBridge({ port, host: '127.0.0.1', instanceId: 'wake-relay-1', handshakeTimeoutMs: 100, promotionJitterMs: 1, maxReconnectDelayMs: 100 });
      bridges.push(relay);
      await relay.connect();

      let safari = await browser(port, SAFARI_ORIGIN);
      await waitFor(() => keysOf(hub) === SAFARI_KEY && keysOf(relay) === SAFARI_KEY, 'safari reaches the hub and the relay');
      checkEqual(hub.sleepingBrowsers.length, 0, 'an attached Safari is not asleep');

      const before = Date.now();
      await closeSocket(safari.socket);
      await waitFor(() => keysOf(hub) === '' && keysOf(relay) === '', 'safari goes quiet');
      const asleep = hub.sleepingBrowsers;
      checkEqual(asleep.map((entry) => entry.key).join(','), SAFARI_KEY, 'the hub remembers the Safari that went quiet');
      check(asleep[0].kind === 'safari' && asleep[0].lastSeenAt >= before && asleep[0].wakeTimedOut === false, 'with when it was last seen, and no wait run out yet');
      await waitFor(() => relay.sleepingBrowsers.length === 1, 'the relay hears of it');
      checkEqual(relay.sleepingBrowsers[0].key, SAFARI_KEY, 'a relay is told which Safari is asleep');

      const file = path.join(record, BROWSER_PRESENCE_FILENAME);
      const written = JSON.parse(fs.readFileSync(file, 'utf8'));
      checkEqual(written.browsers.map((entry) => entry.key).join(','), SAFARI_KEY, 'and it is written down on disk');
      checkEqual((fs.statSync(file).mode & 0o777).toString(8), '600', 'in a file only this user can read');

      safari = await browser(port, SAFARI_ORIGIN);
      await waitFor(() => keysOf(hub) === SAFARI_KEY && keysOf(relay) === SAFARI_KEY, 'safari wakes');
      checkEqual(hub.sleepingBrowsers.length, 0, 'once it is back it is not asleep');
      await waitFor(() => relay.sleepingBrowsers.length === 0, 'and the relay hears that too');

      // A Safari turned away by policy is not coming back by itself.
      const strictPort = await getFreePort();
      const strict = await startHub('wake-hub-1b', strictPort);
      const refused = await browser(strictPort, SAFARI_ORIGIN);
      await waitFor(() => keysOf(strict) === SAFARI_KEY, 'a second hub takes a Safari');
      await closeSocket(refused.socket, 1008);
      await waitFor(() => keysOf(strict) === '', 'that Safari is closed by policy');
      checkEqual(strict.sleepingBrowsers.length, 0, 'a Safari closed by policy is not remembered as asleep');

      const chrome = await browser(port, CHROME_ORIGIN);
      await waitFor(() => keysOf(hub) === `${CHROME_KEY},${SAFARI_KEY}`, 'chrome attaches too');
      await closeSocket(chrome.socket);
      await waitFor(() => keysOf(hub) === SAFARI_KEY, 'chrome goes');
      checkEqual(hub.sleepingBrowsers.length, 0, 'Chrome is not remembered: its worker is not ended while it is connected');

      // A server that has only just started knows Safari from the record.
      await closeSocket(safari.socket);
      await waitFor(() => keysOf(hub) === '', 'safari goes quiet again');
      const fresh = new WebSocketBridge({ port: await getFreePort(), host: '127.0.0.1', instanceId: 'wake-fresh' });
      bridges.push(fresh);
      await fresh.connect();
      checkEqual(fresh.sleepingBrowsers.length, 0, 'a bridge that was not asked to keep the record knows nothing of it');
      fresh.rememberBrowsers(record);
      checkEqual(fresh.sleepingBrowsers.map((entry) => entry.key).join(','), SAFARI_KEY, 'one that keeps it learns the sleeping Safari from disk');
    }

    console.log('\n=== 2. the record on disk ===');
    {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fsb-wake-presence-'));
      let now = 1_900_000_000_000;
      const presence = new BrowserPresence({ rootPath: dir, now: () => now });
      const file = path.join(dir, BROWSER_PRESENCE_FILENAME);
      checkEqual(presence.read().length, 0, 'no record reads as none');

      presence.recordSeen('safari-legacy', 'safari');
      checkEqual(JSON.stringify(presence.read()), JSON.stringify([{ key: 'safari-legacy', kind: 'safari', lastSeenAt: now }]), 'a sighting is recorded');
      const firstSeen = now;
      now += 10_000;
      presence.recordSeen('safari-legacy', 'safari');
      checkEqual(JSON.parse(fs.readFileSync(file, 'utf8')).browsers[0].lastSeenAt, firstSeen, 'a browser coming and going is written down at most once a minute');
      now += 60_000;
      presence.recordSeen('safari-legacy', 'safari');
      checkEqual(JSON.parse(fs.readFileSync(file, 'utf8')).browsers[0].lastSeenAt, now, 'and again after that');

      now += 1_000;
      presence.recordWaitedOut('safari-legacy', 'safari', 1);
      const waited = JSON.parse(fs.readFileSync(file, 'utf8')).browsers[0];
      check(waited.waitedOutAt === now && waited.lastSeenAt === now - 1_000, 'a wait that ran out is recorded beside the sighting');
      now += 1_000;
      presence.recordSeen('safari-legacy', 'safari');
      const seenAgain = JSON.parse(fs.readFileSync(file, 'utf8')).browsers[0];
      check(seenAgain.lastSeenAt === now && seenAgain.waitedOutAt === undefined, 'seeing it again clears that, even inside the minute');

      presence.recordWaitedOut('safari-12345678', 'safari', now - 5_000);
      check(presence.read().some((entry) => entry.key === 'safari-12345678' && entry.waitedOutAt === now), 'a wait for a Safari the record lacks adds it');

      for (let index = 0; index < 20; index += 1) {
        now += 61_000;
        presence.recordSeen(`safari-${String(10_000_000 + index)}`, 'safari');
      }
      const kept = presence.read();
      check(kept.length === 16 && kept[kept.length - 1].key === 'safari-10000019', 'the record keeps the 16 seen most recently');
      checkEqual(fs.readdirSync(dir).join(','), BROWSER_PRESENCE_FILENAME, 'and leaves no temporary file behind');

      fs.writeFileSync(file, '{ not json');
      const after = new BrowserPresence({ rootPath: dir, now: () => now });
      checkEqual(after.read().length, 0, 'a damaged record reads as none and does not throw');
      after.recordSeen('safari-legacy', 'safari');
      checkEqual(after.read().length, 1, 'and is replaced by the next sighting');

      checkEqual(parseSightings({ v: 2, browsers: [{ key: 'safari-legacy', kind: 'safari', lastSeenAt: 5 }] }).length, 0, 'a record of another format is ignored');
      checkEqual(
        parseSightings({
          v: 1,
          browsers: [
            { key: 'Safari Legacy', kind: 'safari', lastSeenAt: 5 },
            { key: 'safari-legacy', kind: 'firefox', lastSeenAt: 5 },
            { key: 'safari-legacy', kind: 'safari', lastSeenAt: -1 },
            { key: 'safari-legacy', kind: 'safari', lastSeenAt: 5, waitedOutAt: 'soon' },
            { key: 'safari-legacy', kind: 'safari', lastSeenAt: 9 },
            null,
          ],
        }).map((entry) => `${entry.key}:${entry.lastSeenAt}:${entry.waitedOutAt}`).join(','),
        'safari-legacy:9:undefined',
        'bad lines are dropped, a bad wait time is left out, and the latest line for a key wins',
      );
      const relative = new BrowserPresence({ rootPath: 'relative/dir' });
      relative.recordSeen('safari-legacy', 'safari');
      checkEqual(relative.read().length, 0, 'a relative folder is never written to');
    }

    console.log('\n=== 3. a call waits for a sleeping Safari, then goes on ===');
    {
      const port = await getFreePort();
      const hub = await startHub('wake-hub-3', port);
      let safari = await browser(port, SAFARI_ORIGIN);
      await waitFor(() => keysOf(hub) === SAFARI_KEY, 'safari attaches');
      await closeSocket(safari.socket);
      await waitFor(() => keysOf(hub) === '', 'safari goes quiet');

      const session = await openSession(hub, { wakeWaitMs: 5_000 });
      let settled = false;
      const call = timed(session.call('list_tabs')).then((outcome) => { settled = true; return outcome; });
      await sleep(400);
      checkEqual(settled, false, 'with nothing attached, a call waits for the Safari that went quiet');
      safari = await browser(port, SAFARI_ORIGIN);
      const { result, ms } = await call;
      check(result.isError !== true && textOf(result).includes('"activeTabId": 7'), 'once Safari wakes, the call goes on and succeeds');
      check(ms >= 350 && ms < 4_000, `it waited only until Safari was back (${ms}ms)`);
      checkEqual(safari.requests('mcp:get-tabs').length, 1, 'and reached Safari once');

      // Through a relay: the relay hears of Safari from its hub.
      const relay = new WebSocketBridge({ port, host: '127.0.0.1', instanceId: 'wake-relay-3', handshakeTimeoutMs: 100, promotionJitterMs: 1, maxReconnectDelayMs: 100 });
      bridges.push(relay);
      await relay.connect();
      await waitFor(() => keysOf(relay) === SAFARI_KEY, 'the relay sees safari');
      await closeSocket(safari.socket);
      await waitFor(() => relay.sleepingBrowsers.length === 1, 'the relay hears safari went quiet');
      const relayed = await openSession(relay, { wakeWaitMs: 5_000 });
      let relaySettled = false;
      const relayCall = timed(relayed.call('list_tabs')).then((outcome) => { relaySettled = true; return outcome; });
      await sleep(300);
      checkEqual(relaySettled, false, 'a session on a relay waits too');
      safari = await browser(port, SAFARI_ORIGIN);
      const viaRelay = await relayCall;
      check(viaRelay.result.isError !== true && textOf(viaRelay.result).includes('"activeTabId": 7'), 'and goes on through the hub once Safari is back');
      await closeSocket(safari.socket);
      await waitFor(() => keysOf(hub) === '', 'safari goes quiet once more');
    }

    console.log('\n=== 4. a wait that runs out, then calls that fail at once ===');
    {
      const port = await getFreePort();
      const hub = await startHub('wake-hub-4', port);
      const record = fs.mkdtempSync(path.join(os.tmpdir(), 'fsb-wake-record-'));
      hub.rememberBrowsers(record);
      let safari = await browser(port, SAFARI_ORIGIN);
      await waitFor(() => keysOf(hub) === SAFARI_KEY, 'safari attaches');
      await closeSocket(safari.socket);
      await waitFor(() => keysOf(hub) === '', 'safari goes quiet');

      const session = await openSession(hub, { wakeWaitMs: 400 });
      const first = await timed(session.call('list_tabs'));
      check(first.result.isError === true && first.ms >= 350, `a call waits the full time when Safari does not wake (${first.ms}ms)`);
      const text = textOf(first.result);
      check(text.includes('No browser is attached') && text.includes('asleep or closed') && text.includes(SAFARI_KEY), 'then fails naming the Safari that is asleep or closed');
      check(/FSB waited \d+ s for it to wake/.test(text), 'saying it waited');
      check(text.includes("click FSB in Safari's toolbar or load any page in Safari"), 'and how to wake it');
      check(text.includes('Detected: Extension'), 'with the usual not-connected code for a call nothing ties to a browser');
      checkEqual(hub.sleepingBrowsers[0].wakeTimedOut, true, 'the Safari is marked as waited out');
      const recorded = JSON.parse(fs.readFileSync(path.join(record, BROWSER_PRESENCE_FILENAME), 'utf8')).browsers[0];
      check(typeof recorded.waitedOutAt === 'number' && recorded.waitedOutAt >= recorded.lastSeenAt, 'here and on disk, for every other server');

      const second = await timed(session.call('list_tabs'));
      check(second.result.isError === true && second.ms < 300, `the next call fails at once (${second.ms}ms)`);
      check(textOf(second.result).includes('An earlier call already waited for it'), 'saying an earlier call already waited');
      const otherSession = await openSession(hub, { wakeWaitMs: 400 });
      const third = await timed(otherSession.call('list_tabs'));
      check(third.result.isError === true && third.ms < 300, `so does another session's (${third.ms}ms)`);

      safari = await browser(port, SAFARI_ORIGIN);
      await waitFor(() => keysOf(hub) === SAFARI_KEY, 'safari is back');
      await sleep(5);
      await closeSocket(safari.socket);
      await waitFor(() => keysOf(hub) === '', 'and goes quiet again');
      checkEqual(hub.sleepingBrowsers[0].wakeTimedOut, false, 'seen again, it is waited for again');
    }

    console.log('\n=== 5. a session tied to Safari waits; another session\'s Chrome call does not ===');
    {
      const port = await getFreePort();
      const hub = await startHub('wake-hub-5', port);
      const chrome = await browser(port, CHROME_ORIGIN);
      const safari = await browser(port, SAFARI_ORIGIN);
      await waitFor(() => keysOf(hub) === `${CHROME_KEY},${SAFARI_KEY}`, 'chrome and safari attach');
      const queue = new TaskQueue();
      const inSafari = await openSession(hub, { wakeWaitMs: 1_200, queue });
      const inChrome = await openSession(hub, { wakeWaitMs: 1_200, queue });
      const placed = await inSafari.call('list_tabs', { browser: 'safari' });
      check(placed.isError !== true, 'one session works in Safari');
      checkEqual(safari.requests('mcp:get-tabs').length, 1, 'its call reached Safari');
      await closeSocket(safari.socket);
      await waitFor(() => keysOf(hub) === CHROME_KEY, 'safari goes quiet while chrome stays');

      let tiedSettled = false;
      const tied = timed(inSafari.call('list_tabs')).then((outcome) => { tiedSettled = true; return outcome; });
      await sleep(150);
      const chromeCall = await timed(inChrome.call('list_tabs', { browser: 'chrome' }));
      check(chromeCall.result.isError !== true && chromeCall.ms < 800, `another session's call to Chrome goes on while the first waits (${chromeCall.ms}ms)`);
      checkEqual(tiedSettled, false, 'the session in Safari is still waiting for Safari');
      const tiedOutcome = await tied;
      const tiedText = textOf(tiedOutcome.result);
      check(tiedOutcome.result.isError === true && tiedText.includes(`This call belongs to ${SAFARI_KEY}, which is asleep or closed`), 'it fails naming its own browser when Safari does not wake');
      check(tiedText.includes(`"${CHROME_KEY}"`) && tiedText.includes('The call was not sent to another browser.'), 'is not moved to Chrome, and is told it may move there');
      checkEqual(chrome.requests('mcp:get-tabs').length, 1, 'nothing of it reached Chrome: only the other session\'s call did');
    }

    console.log('\n=== 6. a cancelled call stops waiting and never runs its tool ===');
    {
      const port = await getFreePort();
      const hub = await startHub('wake-hub-6', port);
      let safari = await browser(port, SAFARI_ORIGIN);
      await waitFor(() => keysOf(hub) === SAFARI_KEY, 'safari attaches');
      await closeSocket(safari.socket);
      await waitFor(() => keysOf(hub) === '', 'safari goes quiet');
      const session = await openSession(hub, { wakeWaitMs: 3_000 });
      const controller = new AbortController();
      const call = session.call('list_tabs', {}, { signal: controller.signal }).then(
        () => 'resolved',
        (error) => (error && /abort|cancel/i.test(String(error.message || error.name)) ? 'cancelled' : `rejected: ${error && error.message}`),
      );
      await sleep(200);
      controller.abort();
      checkEqual(await call, 'cancelled', 'the caller sees its call cancelled');
      await sleep(100);
      safari = await browser(port, SAFARI_ORIGIN);
      await sleep(400);
      checkEqual(safari.requests().length, 0, 'and the tool never ran: Safari, back later, is sent nothing');
      await closeSocket(safari.socket);
    }

    console.log('\n=== 7. no wait for Chrome, for a Safari never seen, or for list_browsers ===');
    {
      const port = await getFreePort();
      const hub = await startHub('wake-hub-7', port);
      const chrome = await browser(port, CHROME_ORIGIN);
      await waitFor(() => keysOf(hub) === CHROME_KEY, 'chrome attaches');
      await closeSocket(chrome.socket);
      await waitFor(() => keysOf(hub) === '', 'chrome goes');
      const session = await openSession(hub, { wakeWaitMs: 5_000 });
      const noBrowser = await timed(session.call('list_tabs'));
      check(noBrowser.result.isError === true && noBrowser.ms < 500, `with only Chrome gone, a call fails at once as before (${noBrowser.ms}ms)`);
      check(!textOf(noBrowser.result).includes('asleep'), 'with the usual message');
      const unknown = await timed(session.call('list_tabs', { browser: 'safari-0badc0de' }));
      check(unknown.result.isError === true && unknown.ms < 500, `a Safari never seen is not waited for (${unknown.ms}ms)`);

      const safari = await browser(port, SAFARI_ORIGIN);
      await waitFor(() => keysOf(hub) === SAFARI_KEY, 'safari attaches');
      await closeSocket(safari.socket);
      await waitFor(() => keysOf(hub) === '', 'safari goes quiet');
      const listed = await timed(session.call('list_browsers'));
      check(listed.ms < 500, `list_browsers answers at once (${listed.ms}ms)`);
      const body = JSON.parse(textOf(listed.result));
      checkEqual(body.browsers.length, 0, 'it lists no attached browser');
      checkEqual(JSON.stringify(body.sleeping.map((entry) => [entry.browser, entry.kind])), JSON.stringify([[SAFARI_KEY, 'safari']]), 'and the sleeping Safari apart');
      check(typeof body.sleeping[0].lastSeenAt === 'string' && !Number.isNaN(Date.parse(body.sleeping[0].lastSeenAt)), 'with when it was last seen');
      check(body.hint.includes('asleep or closed') && body.hint.includes("FSB in Safari's toolbar"), 'and a hint on waking it');
    }

    console.log('\n=== 8. progress while waiting ===');
    {
      const sleepingSafari = [{ key: SAFARI_KEY, kind: 'safari', lastSeenAt: Date.now(), wakeTimedOut: false }];
      let attached = false;
      const bridge = {
        browserRoster: [],
        isConnected: false,
        get sleepingBrowsers() { return attached ? [] : sleepingSafari; },
        isConnectedTo: (key) => attached && key === SAFARI_KEY,
        noteWakeTimedOut() {},
      };
      const gate = wake.createWakeGate({ bridge, agentScope: new AgentScope({ environment: {} }), waitMs: 2_000, pollMs: 10, progressMs: 100 });
      const notes = [];
      const extra = { _meta: { progressToken: 'wake-1' }, sendNotification: async (note) => { notes.push(note); } };
      const pending = gate('list_tabs', {}, extra);
      await sleep(350);
      attached = true;
      checkEqual(await pending, null, 'the gate lets the tool run once Safari is back');
      check(notes.length >= 2 && notes.every((note) => note.method === 'notifications/progress' && note.params.progressToken === 'wake-1'), `progress is sent while waiting (${notes.length})`);
      check(notes[0].params.message.includes(SAFARI_KEY) && notes[0].params.total === 2, 'naming the browser and the wait');
      check(notes.every((note, index) => index === 0 || note.params.progress >= notes[index - 1].params.progress), 'and never goes backwards');
      checkEqual(await gate('list_browsers', {}, extra), null, 'list_browsers is never held');
      checkEqual(wake.wakeTargetFor({ browserRoster: [], isConnected: false }, new AgentScope({ environment: {} }), {}), null, 'a bridge that reports no sleeping browser never waits');
    }

    console.log('\n=== 9. behind an older hub, which names no browser ===');
    {
      let waitedOut = false;
      const olderHub = {
        browserRoster: null,
        isConnected: false,
        sleepingBrowsers: [{ key: SAFARI_KEY, kind: 'safari', lastSeenAt: Date.now(), wakeTimedOut: false }],
        isConnectedTo: () => false,
        noteWakeTimedOut() { waitedOut = true; },
      };
      const scope = new AgentScope({ environment: {} });
      const gate = wake.createWakeGate({ bridge: olderHub, agentScope: scope, waitMs: 2_000, pollMs: 10 });
      const started = Date.now();
      const pending = gate('list_tabs', {}, {});
      await sleep(100);
      olderHub.isConnected = true;
      checkEqual(await pending, null, 'a wait ends once the older hub has a browser again');
      const waited = Date.now() - started;
      check(waited < 1_000, `without running to the end (${waited} ms)`);
      check(!waitedOut, 'and does not count as a wait that ran out');
      checkEqual(wake.wakeTargetFor(olderHub, scope, { browser: SAFARI_KEY }), null, 'a call naming Safari does not wait while the older hub has a browser');
      checkEqual(wake.wakeTargetFor(olderHub, scope, {}), null, 'nor does a call naming none');
      olderHub.isConnected = false;
      const target = wake.wakeTargetFor(olderHub, scope, { browser: SAFARI_KEY });
      checkEqual(target && target.browser, SAFARI_KEY, 'with no browser there, a call naming Safari waits for it');
    }
  } catch (error) {
    failed++;
    console.error('  FAIL: harness failed:', error && error.stack ? error.stack : error);
  } finally {
    for (const session of sessions) await session.close();
    for (const socket of sockets) {
      try { socket.close(); } catch (_e) { /* already closed */ }
    }
    for (const bridge of bridges.reverse()) {
      try { bridge.disconnect(); } catch (_e) { /* already closed */ }
    }
    inventory.__configureClientInventoryForTests(null);
    try { fs.rmSync(TEMP_HOME, { recursive: true, force: true }); } catch (_e) { /* best effort */ }
  }

  console.log(`\n=== Results: ${passed} passed, ${failed} failed ===`);
  process.exit(failed > 0 ? 1 : 0);
}

main();
