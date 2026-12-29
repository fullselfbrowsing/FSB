// Starts the real extension in headless Chrome and checks that its service
// worker comes up whole.
//
// The other suites read the worker's files as text or run pieces of them in
// Node. Only a browser loads background.js and everything it imports into one
// scope, in order, the way a user's Chrome does, so only here does it show when
// a file is missing, a name is gone or a script asks for something too early.
//
// Too early is the quiet one. A function written in background.js exists from
// the file's first line. One written in extension/background/*.js exists only
// once that file has been imported, and code that runs before then and asks
// `typeof thatFunction` gets 'undefined' and takes its other branch, without an
// error. So the last check puts a trap on each of those names before the
// worker's first line runs, and the trap must catch nothing.
//
// Run: node --test tests/worker-boot.test.mjs
// FSB_CHROME_BIN picks the browser, FSB_BOOT_EXTENSION_DIR another build.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const EXTENSION = process.env.FSB_BOOT_EXTENSION_DIR
  ? resolve(process.env.FSB_BOOT_EXTENSION_DIR)
  : fileURLToPath(new URL('../extension', import.meta.url));

// A cold Chrome on a busy shared machine can take half a minute to answer.
const PATIENCE = 60000;

// The one error the worker may log. Its bridge client looks for FSB's server on
// this computer, the browser under test has no network (see launchOne), and
// Chrome logs that itself in these words. Any other error is a fault.
const NO_BRIDGE = {
  file: '/ws/mcp-bridge-client.js',
  text: "WebSocket connection to 'ws://localhost:7225/' failed: Error in connection establishment: net::ERR_NAME_NOT_RESOLVED",
};

// Most scripts the worker imports ask `typeof module` as they load, to export
// themselves when Node reads them. Nothing in the worker defines that name, so a
// trap on it must catch those reads. That proves on every run that the traps
// work, also while there is no part to put one on.
const ALWAYS_READ_EARLY = 'module';

function installedChromes() {
  const chosen = process.env.FSB_CHROME_BIN;
  if (chosen && existsSync(chosen)) return [chosen];
  const cache = join(homedir(), '.cache', 'puppeteer', 'chrome');
  const newestFirst = existsSync(cache)
    ? readdirSync(cache).sort((a, b) => b.localeCompare(a, 'en', { numeric: true })) : [];
  const inside = [
    'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
    'chrome-mac-x64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
    'chrome-linux64/chrome',
  ];
  return [
    ...newestFirst.flatMap(version => inside.map(file => join(cache, version, file))),
    '/usr/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
  ].filter(file => existsSync(file));
}

// The names a file declares at the start of a line, which is how the worker's
// files write everything at top level (anything nested is indented).
function topLevelNames(file) {
  const source = readFileSync(file, 'utf8');
  const names = [];
  const single = /^(?:async\s+)?(function)\s*\*?\s*([A-Za-z_$][\w$]*)\s*\(|^(class)\s+([A-Za-z_$][\w$]*)|^(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*[=;]/gm;
  for (const [, fn, fnName, , className, valueName] of source.matchAll(single)) {
    names.push({ name: fnName || className || valueName, kind: fn ? 'function' : className ? 'class' : 'value' });
  }
  for (const [, list] of source.matchAll(/^(?:const|let|var)\s+\{([^{}]*)\}\s*=/gm)) {
    for (const entry of list.split(',').map(text => text.trim()).filter(Boolean)) {
      names.push({ name: entry.split('=')[0].split(':').pop().trim(), kind: 'value' });
    }
  }
  return names;
}

function partFiles() {
  const folder = join(EXTENSION, 'background');
  return existsSync(folder)
    ? readdirSync(folder).filter(file => file.endsWith('.js')).sort().map(file => join(folder, file)) : [];
}

// Fails with a reason where a promise would otherwise be waited on for ever.
function inTime(promise, what, ms = PATIENCE) {
  let timer;
  const late = new Promise((_done, fail) => {
    timer = setTimeout(() => fail(new Error(`${what} within ${ms / 1000} seconds`)), ms);
    // Chrome keeps the test alive while it runs; the clock must not after that.
    timer.unref();
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

// Asks again and again until the answer is yes.
async function until(ask, what) {
  for (const deadline = Date.now() + PATIENCE; !await ask(); await sleep(50)) {
    if (Date.now() > deadline) throw new Error(`${what} within ${PATIENCE / 1000} seconds`);
  }
}

// Runs inside the worker while Chrome holds it before its first line. There is
// no chrome.* yet, and merely reading `location` that early ends the worker.
// A script that declares `function name` replaces a configurable property
// without calling its setter, so each trap is gone once its function exists.
function setTraps(names) {
  const caught = [];
  Object.defineProperty(globalThis, '__fsbBootCaught', { value: caught });
  for (const name of names) {
    const note = what => caught.push({ name, what, stack: new Error().stack.split('\n').slice(3).map(line => line.trim()) });
    Object.defineProperty(globalThis, name, {
      configurable: true,
      get() { note('read'); return undefined; },
      // An early assignment would be lost when the part's own function arrives.
      set(value) {
        note('assigned');
        Object.defineProperty(globalThis, name, { value, configurable: true, writable: true, enumerable: true });
      },
    });
  }
}

async function launchOne(chrome) {
  const profile = mkdtempSync(join(tmpdir(), 'fsb-worker-boot-'));
  const child = spawn(chrome, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    // Both keep the system's password store out of a run with a temporary HOME.
    '--use-mock-keychain', '--password-store=basic',
    // No name and no address leads anywhere, this computer's included: the
    // extension dials ws://localhost:7225, where the developer's own FSB may be
    // listening.
    '--host-resolver-rules=MAP * ~NOTFOUND',
    // Branded Chrome ignores --load-extension, but loads one when DevTools asks.
    // Older versions only do that over a pipe. It opens no port, and Chrome
    // quits when it closes, so a killed test leaves no browser behind.
    '--remote-debugging-pipe', '--enable-unsafe-extension-debugging',
    `--user-data-dir=${profile}`, 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] });
  const [, , log, commands, answers] = child.stdio;
  let launchError, stderr = '';
  log.on('data', chunk => { stderr = (stderr + chunk).slice(-4096); });
  const running = () => !launchError && child.exitCode === null && child.signalCode === null;

  const close = async () => {
    if (running()) {
      const exited = new Promise(done => child.once('exit', done));
      child.kill('SIGTERM');
      await Promise.race([exited, sleep(5000, undefined, { ref: false })]);
      if (running()) {
        child.kill('SIGKILL');
        await Promise.race([exited, sleep(5000, undefined, { ref: false })]);
      }
    }
    // Chrome's helpers outlive it. They hold its pipes, which would keep this
    // process waiting, and still write to the profile. A profile left behind
    // is harmless and must not fail the test.
    for (const pipe of [log, commands, answers]) pipe.destroy();
    for (let attempt = 1; attempt <= 10; attempt++) {
      try {
        rmSync(profile, { recursive: true, force: true, maxRetries: 2, retryDelay: 100 });
        return;
      } catch (error) {
        if (attempt === 10) console.warn(`Left Chrome test profile ${profile}: ${error.code}`);
        else await sleep(500);
      }
    }
  };

  let nextId = 1;
  const waiting = new Map();
  const listeners = new Set();
  // Nobody answers for a target, or a Chrome, that is gone.
  const giveUp = (why, sessionId) => {
    for (const [id, call] of waiting) {
      if (sessionId && call.sessionId !== sessionId) continue;
      waiting.delete(id);
      call.fail(new Error(`${call.method}: ${why}`));
    }
  };
  const receive = message => {
    if (message.id) {
      const call = waiting.get(message.id);
      waiting.delete(message.id);
      if (message.error) call?.fail(new Error(`${call.method}: ${message.error.message}`));
      else call?.done(message.result);
      return;
    }
    for (const listener of [...listeners]) listener(message);
    if (message.method === 'Target.detachedFromTarget') giveUp('its target went away', message.params.sessionId);
  };
  // Each message ends with a zero byte, and may come in several pieces.
  let unread = '';
  answers.setEncoding('utf8').on('data', chunk => {
    const messages = (unread + chunk).split('\0');
    unread = messages.pop();
    for (const message of messages) receive(JSON.parse(message));
  });
  for (const pipe of [commands, answers]) pipe.on('error', () => { /* Chrome is gone, which its exit reports */ });
  child.once('error', error => { launchError = error; giveUp('Chrome did not start'); });
  child.once('exit', () => giveUp('Chrome exited'));
  const send = (method, params = {}, sessionId) => inTime(new Promise((done, fail) => {
    const id = nextId++;
    waiting.set(id, { method, sessionId, done, fail });
    commands.write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
  }), `${method}: no answer`);
  // The first event from now on that `matches` accepts.
  const event = (what, matches) => {
    let listener;
    return inTime(new Promise(done => {
      listener = message => { if (matches(message)) done(message); };
      listeners.add(listener);
    }), `${what}: not seen`).finally(() => listeners.delete(listener));
  };
  const evaluate = async (sessionId, expression, awaitPromise = true) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate',
      { expression, returnByValue: true, awaitPromise }, sessionId);
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
    return result.value;
  };
  try {
    await send('Browser.getVersion');
  } catch (error) {
    const neverStarted = !running();
    await close();
    throw Object.assign(new Error(`${chrome}: ${error.message}. ${launchError?.message ?? stderr}`), { neverStarted });
  }
  return { chrome, send, event, evaluate, listen: listener => listeners.add(listener), close };
}

// Ubuntu keeps a Chrome or Chromium outside /opt from using its sandbox, and
// it exits at once. The next one installed may do better.
async function launch(chromes) {
  for (const [index, chrome] of chromes.entries()) {
    try {
      return await launchOne(chrome);
    } catch (error) {
      if (!error.neverStarted || index === chromes.length - 1) throw error;
    }
  }
}

// What a DevTools event says went wrong in the worker, or null.
function errorIn({ method, params }) {
  if (method === 'Runtime.exceptionThrown') {
    const { exception, text, url, lineNumber } = params.exceptionDetails;
    return { from: url ? `${url}:${lineNumber + 1}` : '', text: `${text} ${exception?.description ?? exception?.value ?? ''}`.trim() };
  }
  if (method === 'Runtime.consoleAPICalled' && ['error', 'assert'].includes(params.type)) {
    const frame = params.stackTrace?.callFrames[0];
    return { from: frame ? `${frame.url}:${frame.lineNumber + 1}` : '', text: params.args.map(arg => arg.value ?? arg.description ?? arg.type).join(' ') };
  }
  if (method === 'Log.entryAdded' && params.entry.level === 'error') {
    return { from: params.entry.url ?? '', text: params.entry.text };
  }
  return null;
}

// Loads the extension and follows its worker: each time Chrome starts it, the
// worker is held before its first line until the traps are in place.
async function followWorker(browser, trapped, ownFunction) {
  const starts = [];
  const askedFor = [];
  let announceId;
  const extensionId = new Promise(done => { announceId = done; });

  async function follow({ sessionId, targetInfo }) {
    const release = () => browser.send('Runtime.runIfWaitingForDebugger', {}, sessionId);
    // Chrome has extensions of its own, whose workers arrive here as well.
    if (targetInfo.url !== `chrome-extension://${await extensionId}/background.js`) return release();

    const start = { sessionId, errors: [], threw: false, caught: [], loaded: false, failure: null };
    starts.push(start);
    try {
      await browser.send('Runtime.enable', {}, sessionId);
      await browser.send('Log.enable', {}, sessionId);
      // A held worker settles no promise, so this call must not wait for one.
      await browser.evaluate(sessionId, `(${setTraps})(${JSON.stringify(trapped)})`, false);
      await release();
      // Its own functions exist from the moment background.js begins, and the
      // worker answers nothing more until the script has run to its end.
      await until(() => start.threw || browser.evaluate(sessionId, `typeof ${ownFunction} === 'function'`), 'background.js did not begin');
      start.caught = await browser.evaluate(sessionId, '__fsbBootCaught');
      if (start.threw) throw new Error('its script threw');
      // What it set going as it loaded: the agent registry and the open sessions.
      await browser.evaluate(sessionId, 'Promise.all([fsbAgentRegistryReady, fsbSessionsReady]).then(() => true)');
      await sleep(1000);
      start.loaded = true;
    } catch (error) {
      start.failure = error.message;
    }
    askedFor.shift()?.(start);
  }

  browser.listen(message => {
    if (message.method === 'Target.attachedToTarget' && message.params.targetInfo.type === 'service_worker') {
      follow(message.params).catch(() => { /* one of Chrome's own went away */ });
      return;
    }
    const start = starts.find(({ sessionId }) => sessionId === message.sessionId);
    const error = start && errorIn(message);
    if (error) start.errors.push(error);
    if (error && message.method === 'Runtime.exceptionThrown') start.threw = true;
  });
  // The next start of the worker, once it has loaded or failed to.
  const nextStart = () => inTime(new Promise(done => askedFor.push(done)), 'Chrome did not start the worker', 3 * PATIENCE);

  await browser.send('Target.setAutoAttach', {
    autoAttach: true, waitForDebuggerOnStart: true, flatten: true, filter: [{ type: 'service_worker' }],
  });
  const [first] = await Promise.all([
    nextStart(),
    browser.send('Extensions.loadUnpacked', { path: EXTENSION }).then(({ id }) => announceId(id)),
  ]);
  return { id: await extensionId, starts, first, nextStart };
}

function assertClean(start) {
  const faults = start.errors.filter(({ from, text }) => !(text === NO_BRIDGE.text && from.endsWith(NO_BRIDGE.file)));
  assert.deepEqual(faults, [], 'the worker threw or logged an error');
  assert.ok(start.loaded, `the worker did not finish loading: ${start.failure}`);
}

const chromes = installedChromes();

test('the extension\'s service worker starts whole in Chrome', {
  skip: chromes.length ? false : 'no Chrome here: install Chrome or Chromium, or set FSB_CHROME_BIN',
  timeout: 5 * PATIENCE,
}, async t => {
  const own = topLevelNames(join(EXTENSION, 'background.js'));
  const parts = partFiles();
  const inParts = parts.flatMap(topLevelNames);
  const trapped = inParts.filter(({ kind }) => kind === 'function').map(({ name }) => name);
  const browser = await launch(chromes);
  t.after(browser.close);
  t.diagnostic(`${browser.chrome}; ${parts.length} parts, ${trapped.length} functions trapped`);
  const { id, starts, first, nextStart } = await followWorker(browser,
    [ALWAYS_READ_EARLY, ...trapped], own.find(({ kind }) => kind === 'function').name);

  await t.test('it loads without throwing or logging an error', () => assertClean(first));

  await t.test('every name its files declare is there', async () => {
    assert.ok(first.loaded, 'the worker never finished loading');
    const names = [...own, ...inParts];
    assert.ok(names.length > 400, `the scan sees the declarations (${names.length})`);
    // Naming a missing variable throws, where `typeof` would hide it.
    const kinds = await browser.evaluate(first.sessionId, `(() => {
      const kinds = {};
      ${names.map(({ name }) => `try { kinds.${name} = typeof (0, ${name}); } catch (error) { kinds.${name} = String(error); }`).join('\n')}
      return kinds;
    })()`);
    // A value may still be null or undefined when nothing has used it yet.
    const wrong = names.filter(({ name, kind }) => (kind === 'value' ? /Error/.test(kinds[name]) : kinds[name] !== 'function'));
    assert.deepEqual(wrong.map(({ name }) => `${name}: ${kinds[name]}`), []);
  });

  let page;
  const ask = message => browser.evaluate(page, `chrome.runtime.sendMessage(${JSON.stringify(message)})`);

  await t.test('it answers an extension page', async () => {
    assert.ok(first.loaded, 'the worker never finished loading');
    const { targetId } = await browser.send('Target.createTarget', { url: `chrome-extension://${id}/ui/recording-player.html` });
    const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
    await until(() => browser.evaluate(sessionId, "document.readyState === 'complete' && !!globalThis.chrome?.runtime?.id"),
      'the extension page did not load');
    page = sessionId;
    // Three harmless questions: which MCP clients there are, whether a coding
    // agent could start, and which session replays wait for an approval.
    const clients = await ask({ action: 'getMcpClients' });
    assert.equal(clients?.success, true, JSON.stringify(clients));
    assert.deepEqual(clients.clients, {});
    // Without a task there is nothing to check, and it says so.
    assert.deepEqual(await ask({ type: 'FSB_DELEGATION_PREFLIGHT' }), { ok: false, code: 'invalid_request' });
    assert.deepEqual(await ask({ action: 'getPendingMcpReplayApprovals' }), { success: true, approvals: [] });
  });

  await t.test('stopped, it starts cleanly again and answers', async () => {
    assert.ok(page, 'there is no extension page to ask from');
    const ours = ({ method, params }) => method === 'ServiceWorker.workerVersionUpdated'
      && params.versions.find(({ scriptURL }) => scriptURL === `chrome-extension://${id}/background.js`);
    const [running] = await Promise.all([
      browser.event('the running worker', ours),
      browser.send('ServiceWorker.enable', {}, page),
    ]);
    // While DevTools holds on to a worker, Chrome reports no new start of it.
    await browser.send('Target.detachFromTarget', { sessionId: first.sessionId });
    await Promise.all([
      browser.event('the worker stopped', message => ours(message)?.runningStatus === 'stopped'),
      browser.send('ServiceWorker.stopWorker', { versionId: ours(running).versionId }, page),
    ]);
    const [again, answer] = await Promise.all([nextStart(), ask({ action: 'getMcpClients' })]);
    assertClean(again);
    assert.equal(answer?.success, true, JSON.stringify(answer));
    assert.equal(starts.length, 2, 'the answer came from a second start');
  });

  await t.test('while it loads, nothing asks for a function of a part that is not in yet', () => {
    assert.ok(first.loaded, 'the worker never finished loading');
    for (const { caught } of starts) {
      const [proof] = caught.filter(({ name }) => name === ALWAYS_READ_EARLY);
      assert.ok(proof, `the trap on "${ALWAYS_READ_EARLY}" caught nothing, so the others prove nothing`);
      const [, file, line] = proof.stack[0].match(/chrome-extension:\/\/[a-p]+\/(\S+?):(\d+):\d+/);
      assert.match(readFileSync(join(EXTENSION, file), 'utf8').split('\n')[line - 1], /typeof module/,
        'a trap catches a plain typeof, and names the line');
      assert.deepEqual(caught.filter(({ name }) => name !== ALWAYS_READ_EARLY), []);
    }
  });
});
