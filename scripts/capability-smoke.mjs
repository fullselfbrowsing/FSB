#!/usr/bin/env node

// Run reviewed public reads against a local extension archive in disposable Chrome.
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const { WebSocket } = createRequire(import.meta.url)('../mcp/node_modules/ws');
const inventoryPath = new URL('../catalog/capability-smoke-inventory.json', import.meta.url);
const route = 'mcp:capabilities-invoke';
const timeout = 30_000;
let requestId = 0;

const usage = 'Usage: node scripts/capability-smoke.mjs <local extension.zip> [case-id ...]';

function evidence(build, entry, outcome, tier = null) {
  return {
    operation: entry.slug,
    case: entry.id,
    observedAt: new Date().toISOString(),
    build,
    source: 'chrome',
    route,
    tier,
    outcome
  };
}

async function waitFor(check) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const result = await check();
    if (result) return result;
    await sleep(100);
  }
  throw new Error('deadline');
}

async function connect(url) {
  const socket = new WebSocket(url, { handshakeTimeout: timeout });
  // A worker can exit between protocol requests or during cleanup.
  socket.on('error', () => {});
  await once(socket, 'open');
  return socket;
}

async function cdp(socket, method, params = {}) {
  if (socket.readyState !== WebSocket.OPEN) throw new Error('protocol-unavailable');
  const id = ++requestId;
  return new Promise((resolveResponse, reject) => {
    function finish(error, result) {
      clearTimeout(timer);
      socket.off('message', onMessage);
      socket.off('close', onClose);
      if (error) reject(error);
      else resolveResponse(result);
    }
    function onClose() {
      finish(new Error('protocol-unavailable'));
    }
    function onMessage(buffer) {
      const message = JSON.parse(buffer.toString());
      if (message.id !== id) return;
      if (message.error) finish(new Error('protocol-error'));
      else finish(null, message.result);
    }
    const timer = setTimeout(() => finish(new Error('deadline')), timeout);
    socket.on('message', onMessage);
    socket.once('close', onClose);
    socket.send(JSON.stringify({ id, method, params }), error => {
      if (error) finish(new Error('protocol-unavailable'));
    });
  });
}

async function evaluate(socket, expression) {
  const response = await cdp(socket, 'Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true
  });
  if (response.exceptionDetails) throw new Error('worker-error');
  return response.result.value;
}

async function readDevTools(port, path) {
  const response = await fetch('http://127.0.0.1:' + port + '/json' + path, {
    signal: AbortSignal.timeout(3000)
  });
  if (!response.ok) throw new Error('devtools-unavailable');
  return response.json();
}

// Runs inside the installed service worker. Only the verdict crosses CDP.
async function runInWorker(entry, deadline) {
  const origin = new URL(entry.url).origin;
  const descriptor = FsbRecipeIndex.descriptors.find(item => item.slug === entry.slug);
  if (descriptor?.sideEffectClass !== 'read') return { outcome: 'read-policy-blocked' };

  const { hostname } = new URL(entry.url);
  if (hostname !== descriptor.service && !hostname.endsWith('.' + descriptor.service)) {
    return { outcome: 'origin-mismatch' };
  }

  const opened = await chrome.tabs.create({ url: entry.url, active: true });
  try {
    let tab = await chrome.tabs.get(opened.id);
    const loaded = () => tab.status === 'complete' && tab.url && tab.url !== 'about:blank';
    while (!loaded() && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 100));
      tab = await chrome.tabs.get(opened.id);
    }
    if (!loaded()) return { outcome: 'navigation-timeout' };
    if (new URL(tab.url).origin !== origin) return { outcome: 'origin-mismatch' };

    // The bridge handler enters the same dispatcher and router as the MCP tool.
    // Supplying the selected tab and its origin keeps the production pins active.
    const result = await mcpBridgeClient._handleCapabilitiesInvoke({
      slug: entry.slug,
      params: entry.params,
      tab_id: tab.id,
      origin
    });
    const tier = ['T0', 'T1a', 'T1b', 'T2', 'T3'].includes(result?.tier) ? result.tier : null;
    if (result?.success !== true) {
      const code = result?.code || result?.errorCode;
      const status = result?.status;
      const known = {
        401: 'login-required',
        403: 'forbidden',
        404: 'not-found',
        410: 'retired',
        429: 'rate-limited'
      };
      if (Number.isInteger(status) && known[status]) return { tier, outcome: known[status] };
      if (Number.isInteger(status) && status >= 500) return { tier, outcome: 'server-error' };
      if (code === 'RECIPE_ORIGIN_MISMATCH') return { tier, outcome: 'origin-mismatch' };
      if (code === 'RECIPE_CONSENT_REQUIRED') return { tier, outcome: 'consent-required' };
      if (code === 'RECIPE_DOM_FALLBACK_PENDING') return { tier, outcome: 'fallback-required' };
      return { tier, outcome: 'invoke-failed' };
    }

    let value = result.data;
    for (const part of entry.expect.path) {
      value = value != null && Object.hasOwn(value, part) ? value[part] : undefined;
    }
    const matches = {
      'nonempty-array': Array.isArray(value) && value.length > 0,
      object: value !== null && typeof value === 'object' && !Array.isArray(value),
      string: typeof value === 'string' && value.trim().length > 0,
      'positive-number': typeof value === 'number' && value > 0
    };
    return { tier, outcome: matches[entry.expect.kind] ? 'pass' : 'shape-mismatch' };
  } finally {
    await chrome.tabs.remove(opened.id).catch(() => {});
  }
}

async function closeChrome(chrome) {
  if (!chrome || chrome.exitCode !== null || chrome.signalCode !== null || !chrome.pid) return;
  const exited = once(chrome, 'exit');
  chrome.kill('SIGTERM');
  await Promise.race([exited, sleep(5000, undefined, { ref: false })]);
  if (chrome.exitCode === null && chrome.signalCode === null) {
    chrome.kill('SIGKILL');
    await exited;
  }
}

async function run(packagePath, cases, browserBin, build) {
  const scratch = mkdtempSync(join(tmpdir(), 'fsb-capability-smoke-'));
  const profile = join(scratch, 'profile');
  const extension = join(scratch, 'extension');
  let chrome;
  let browserSocket;
  let workerSocket;
  try {
    execFileSync('unzip', ['-q', packagePath, '-d', extension], { stdio: 'ignore' });
    chrome = spawn(browserBin, [
      '--headless=new',
      '--no-first-run',
      '--no-default-browser-check',
      '--use-mock-keychain',
      '--disable-background-networking',
      '--disable-sync',
      '--remote-debugging-port=0',
      '--enable-unsafe-extension-debugging',
      // The standalone run exercises the extension route without pairing to a local daemon.
      '--host-resolver-rules=MAP localhost ~NOTFOUND',
      '--user-data-dir=' + profile,
      'about:blank'
    ], { stdio: 'ignore' });
    let launchFailed = false;
    chrome.on('error', () => { launchFailed = true; });

    const portFile = join(profile, 'DevToolsActivePort');
    const port = await waitFor(() => {
      if (launchFailed || chrome.exitCode !== null || chrome.signalCode !== null) {
        throw new Error('chrome-unavailable');
      }
      if (!existsSync(portFile)) return null;
      const candidate = Number(readFileSync(portFile, 'utf8').split('\n')[0]);
      return Number.isInteger(candidate) && candidate > 0 ? candidate : null;
    });
    const version = await readDevTools(port, '/version');
    browserSocket = await connect(version.webSocketDebuggerUrl);
    const { id } = await cdp(browserSocket, 'Extensions.loadUnpacked', { path: extension });
    const worker = await waitFor(async () => (await readDevTools(port, '/list')).find(
      target => target.type === 'service_worker' && target.url.startsWith('chrome-extension://' + id + '/')
    ));
    workerSocket = await connect(worker.webSocketDebuggerUrl);
    await waitFor(() => evaluate(workerSocket,
      'typeof FsbRecipeIndex === "object" && typeof FsbCapabilityRouter === "object" && typeof mcpBridgeClient === "object"'));
    for (const [index, entry] of cases.entries()) {
      if (index > 0) await sleep(1000);
      let verdict;
      try {
        const expression = '(' + runInWorker.toString() + ')(' + JSON.stringify(entry) + ',' + (Date.now() + 20_000) + ')';
        verdict = await evaluate(workerSocket, expression);
      } catch (error) {
        const outcome = error.message === 'deadline' ? 'invoke-timeout' : 'runner-error';
        console.log(JSON.stringify(evidence(build, entry, outcome)));
        process.exitCode = 1;
        return;
      }
      console.log(JSON.stringify(evidence(build, entry, verdict.outcome, verdict.tier)));
      if (verdict.outcome !== 'pass') process.exitCode = 1;
    }
  } finally {
    workerSocket?.close();
    browserSocket?.close();
    await closeChrome(chrome);
    rmSync(scratch, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}

async function main(args) {
  if (!args.length || args[0] === '--help') {
    console.log(usage);
    process.exitCode = args.length ? 0 : 2;
    return;
  }
  const [packageArg, ...caseIds] = args;
  const { publicCases } = JSON.parse(readFileSync(inventoryPath, 'utf8'));
  const cases = caseIds.length ? caseIds.map(id => publicCases.find(entry => entry.id === id)) : publicCases;
  if (!cases.length || cases.some(entry => !entry) || new Set(cases).size !== cases.length) {
    console.error('Choose each smoke case once. Available cases: ' + publicCases.map(entry => entry.id).join(', '));
    process.exitCode = 2;
    return;
  }
  if (cases.some(entry => {
    const { protocol, username, password } = new URL(entry.url);
    return protocol !== 'https:' || username || password;
  })) {
    console.error('The smoke inventory must use HTTPS public URLs without credentials.');
    process.exitCode = 2;
    return;
  }

  const packagePath = resolve(packageArg);
  const browserBin = [
    process.env.FSB_CHROME_BIN,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium'
  ].find(path => path && existsSync(path));
  if (!packagePath.endsWith('.zip') || !existsSync(packagePath) || !browserBin) {
    console.error('A local extension archive and Chrome are required. Set FSB_CHROME_BIN if needed.');
    process.exitCode = 2;
    return;
  }

  const build = createHash('sha256').update(readFileSync(packagePath)).digest('hex');
  try {
    await run(packagePath, cases, browserBin, build);
  } catch {
    console.error('Chrome smoke setup or cleanup failed.');
    process.exitCode = 2;
  }
}

await main(process.argv.slice(2)).catch(() => {
  console.error('Unable to start the Chrome smoke run.');
  process.exitCode = 2;
});
