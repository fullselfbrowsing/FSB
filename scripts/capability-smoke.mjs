#!/usr/bin/env node

// Run reviewed reads against a local extension archive in disposable Chrome.
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const { WebSocket } = createRequire(import.meta.url)('../mcp/node_modules/ws');
const inventoryPath = new URL('../catalog/capability-smoke-inventory.json', import.meta.url);
const route = 'mcp:capabilities-invoke';
const timeout = 30_000;
let requestId = 0;

const usage = [
  'Usage: node scripts/capability-smoke.mjs <local extension.zip> [case-id ...]',
  '       node scripts/capability-smoke.mjs <local extension.zip> --jira-pilot <https://tenant.atlassian.net>',
  '       node scripts/capability-smoke.mjs <local extension.zip> --asana-pilot <workspace-gid>',
  '       node scripts/capability-smoke.mjs <local extension.zip> --bitbucket-pilot <local JSON file>'
].join('\n');

export function paginationCase(flag, value) {
  if (flag === '--jira-pilot' && /^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.atlassian\.net\/?$/.test(value)) {
    return {
      id: 'jira-pilot-pagination',
      slug: 'jira.search_issues',
      url: new URL(value).origin,
      params: { jql: 'ORDER BY created DESC, key DESC', max_results: 1 },
      expect: { path: ['issues'], kind: 'nonempty-array' },
      pagination: { cursorArg: 'next_page_token', lastFlag: 'is_last', recordKeys: ['id', 'key'] },
      signIn: 'Jira'
    };
  }
  if (flag === '--asana-pilot' && typeof value === 'string' && /^\d{1,32}$/.test(value)) {
    return {
      id: 'asana-pilot-pagination',
      slug: 'asana.list_projects',
      url: 'https://app.asana.com',
      params: { workspace_gid: value, limit: 1 },
      expect: { path: ['data'], kind: 'nonempty-array' },
      pagination: { cursorArg: 'offset', recordKeys: ['gid'] },
      signIn: 'Asana'
    };
  }
  return null;
}

export function bitbucketPaginationCase(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length !== 2) return null;
  const { workspace, search_query: query } = input;
  if (typeof workspace !== 'string' || !/^[a-z0-9_-]{1,128}$/i.test(workspace)
    || typeof query !== 'string' || !query.trim() || query.length > 1024) return null;
  return {
    id: 'bitbucket-pilot-pagination',
    slug: 'bitbucket.search_code',
    url: 'https://bitbucket.org',
    params: { workspace, search_query: query, pagelen: 1 },
    expect: { path: ['matched_files'], kind: 'nonempty-array' },
    pagination: {
      tier: 'T1a', cursorArg: 'next_cursor', cursorPath: ['data', 'next_cursor'],
      pair: { arg: 'request_id', path: ['data', 'request_id'] }, moreFlag: 'has_more', recordKeys: ['path']
    },
    signIn: 'Bitbucket'
  };
}

function readBitbucketCase(path) {
  try {
    const stat = statSync(path);
    if (stat.isFile() && stat.size <= 8192) return bitbucketPaginationCase(JSON.parse(readFileSync(path, 'utf8')));
  } catch { /* Report a fixed error without private arguments or filenames. */ }
  return null;
}

function evidence(build, runtimeBuild, entry, outcome, tier = null) {
  return {
    operation: entry.slug,
    case: entry.id,
    observedAt: new Date().toISOString(),
    build,
    ...(runtimeBuild ? { runtimeBuild } : {}),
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
export async function runInWorker(entry, deadline, selectedTabId) {
  const origin = new URL(entry.url).origin;
  const descriptor = FsbRecipeIndex.descriptors.find(item => item.slug === entry.slug);
  if (descriptor?.sideEffectClass !== 'read') return { outcome: 'read-policy-blocked' };

  const { hostname } = new URL(entry.url);
  if (hostname !== descriptor.service && !hostname.endsWith('.' + descriptor.service)) {
    return { outcome: 'origin-mismatch' };
  }

  function valueAt(value, path) {
    for (const part of path) {
      value = value != null && Object.hasOwn(value, part) ? value[part] : undefined;
    }
    return value;
  }
  function expectedValue(result) { return valueAt(result.data, entry.expect.path); }

  function checkResult(result) {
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
      if (code === 'RECIPE_LOGGED_OUT') return { tier, outcome: 'login-required' };
      if (code === 'RECIPE_TIMEOUT') return { tier, outcome: 'invoke-timeout' };
      if (code === 'RECIPE_NETWORK_ERROR') return { tier, outcome: 'network-error' };
      if (code === 'RECIPE_BAD_INPUT') return { tier, outcome: 'bad-input' };
      if (code === 'RECIPE_RESPONSE_TOO_LARGE') return { tier, outcome: 'response-too-large' };
      if (code === 'RECIPE_RESPONSE_SHAPE_INVALID') return { tier, outcome: 'shape-mismatch' };
      return { tier, outcome: 'invoke-failed' };
    }

    const value = expectedValue(result);
    const matches = {
      'nonempty-array': Array.isArray(value) && value.length > 0,
      object: value !== null && typeof value === 'object' && !Array.isArray(value),
      string: typeof value === 'string' && value.trim().length > 0,
      'positive-number': typeof value === 'number' && value > 0
    };
    return { tier, outcome: matches[entry.expect.kind] ? 'pass' : 'shape-mismatch' };
  }

  const opened = selectedTabId === undefined
    ? await chrome.tabs.create({ url: entry.url, active: true })
    : { id: selectedTabId };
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
    function invoke(params) {
      return mcpBridgeClient._handleCapabilitiesInvoke({
        slug: entry.slug, params, tab_id: tab.id, origin
      });
    }
    const first = await invoke(entry.params);
    const firstCheck = checkResult(first);
    if (!entry.pagination || firstCheck.outcome !== 'pass') return firstCheck;
    const { tier = 'T1b', cursorArg, cursorPath = ['nextCursor'], pair, lastFlag, moreFlag, recordKeys } = entry.pagination;
    if (firstCheck.tier !== tier) return { tier: firstCheck.tier, outcome: 'unexpected-route' };
    const firstPage = expectedValue(first);
    if (first.projectionMiss || firstPage.length !== 1) {
      return { tier: firstCheck.tier, outcome: 'unexpected-page-result' };
    }
    const cursor = valueAt(first, cursorPath);
    const companion = pair && valueAt(first, pair.path);
    const validCursor = value => typeof value === 'string' && value.length > 0 && value.length <= 2048;
    if (!validCursor(cursor) || (pair && !validCursor(companion))
      || (lastFlag && first.data[lastFlag] === true) || (moreFlag && first.data[moreFlag] !== true)) {
      return { tier: firstCheck.tier, outcome: 'second-page-unavailable' };
    }

    // Both pages travel through the same production route. The cursor and record
    // identifiers stay in the extension worker and are never part of the verdict.
    const nextParams = { ...entry.params, [cursorArg]: cursor };
    if (pair) nextParams[pair.arg] = companion;
    const second = await invoke(nextParams);
    const secondCheck = checkResult(second);
    if (secondCheck.outcome !== 'pass') return secondCheck;
    if (secondCheck.tier !== tier) return { tier: secondCheck.tier, outcome: 'unexpected-route' };
    const secondPage = expectedValue(second);
    const firstRecord = firstPage[0];
    const secondRecord = secondPage[0];
    const validIdentifier = (value, key) => key === 'gid'
      ? typeof value === 'string' && /^\d+$/.test(value)
      : (typeof value === 'string' ? value.length > 0 : Number.isSafeInteger(value));
    const key = recordKeys.find(name =>
      validIdentifier(firstRecord?.[name], name) && validIdentifier(secondRecord?.[name], name));
    if (second.projectionMiss || secondPage.length !== 1 || !key ||
        String(firstRecord[key]) === String(secondRecord[key])) {
      return { tier: secondCheck.tier, outcome: 'unexpected-page-result' };
    }
    return secondCheck;
  } finally {
    await chrome.tabs.remove(opened.id).catch(() => {});
  }
}

async function waitForSignIn(app) {
  const terminal = createInterface({ input: process.stdin, output: process.stderr });
  terminal.once('SIGINT', () => terminal.close());
  try {
    await Promise.race([
      terminal.question('Sign in to ' + app + ' in the disposable Chrome window. Return to the app and press Enter here. '),
      once(terminal, 'close').then(() => { throw new Error('sign-in-cancelled'); })
    ]);
  } finally {
    terminal.close();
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
      ...(cases[0].signIn ? [] : ['--headless=new']),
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
    async function connectWorker() {
      const worker = await waitFor(async () => (await readDevTools(port, '/list')).find(
        target => target.type === 'service_worker' && target.url.startsWith('chrome-extension://' + id + '/')
      ));
      workerSocket = await connect(worker.webSocketDebuggerUrl);
      await waitFor(() => evaluate(workerSocket,
        'typeof FsbRecipeIndex === "object" && typeof FsbCapabilityRouter === "object" && typeof mcpBridgeClient === "object"'));
    }
    await connectWorker();
    let selectedTabId;
    if (cases[0].signIn) {
      selectedTabId = await evaluate(workerSocket,
        'chrome.tabs.create({ active: true, url: ' + JSON.stringify(cases[0].url) + ' }).then(tab => tab.id)');
      await waitForSignIn(cases[0].signIn);
      if (workerSocket.readyState !== WebSocket.OPEN) await connectWorker();
    }
    const runtimeBuild = await evaluate(workerSocket,
      '/^[a-f0-9]{64}$/.test(FsbRecipeIndex.verification?.build) ? FsbRecipeIndex.verification.build : null');
    for (const [index, entry] of cases.entries()) {
      if (index > 0) await sleep(1000);
      let verdict;
      try {
        const invocationArgs = [entry, Date.now() + 20_000, selectedTabId].map(value => JSON.stringify(value) ?? 'undefined');
        const expression = '(' + runInWorker.toString() + ')(' + invocationArgs.join(',') + ')';
        verdict = await evaluate(workerSocket, expression);
      } catch (error) {
        const outcome = error.message === 'deadline' ? 'invoke-timeout' : 'runner-error';
        console.log(JSON.stringify(evidence(build, runtimeBuild, entry, outcome)));
        process.exitCode = 1;
        return;
      }
      console.log(JSON.stringify(evidence(build, runtimeBuild, entry, verdict.outcome, verdict.tier)));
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
  let cases;
  if (['--jira-pilot', '--asana-pilot', '--bitbucket-pilot'].includes(caseIds[0])) {
    const [flag, value] = caseIds;
    const entry = caseIds.length === 2 && (flag === '--bitbucket-pilot' ? readBitbucketCase(value) : paginationCase(flag, value));
    if (!entry) {
      const messages = {
        '--jira-pilot': 'Provide exactly one HTTPS Jira Cloud tenant origin for --jira-pilot.',
        '--asana-pilot': 'Provide exactly one numeric Asana workspace GID for --asana-pilot.',
        '--bitbucket-pilot': 'Provide a local JSON file with the workspace and search_query for --bitbucket-pilot.'
      };
      console.error(messages[flag]);
      process.exitCode = 2;
      return;
    }
    if (!process.stdin.isTTY || !process.stderr.isTTY) {
      console.error(entry.signIn + ' pilot requires an interactive terminal for sign-in in disposable Chrome.');
      process.exitCode = 2;
      return;
    }
    cases = [entry];
  } else {
    const { publicCases } = JSON.parse(readFileSync(inventoryPath, 'utf8'));
    cases = caseIds.length ? caseIds.map(id => publicCases.find(entry => entry.id === id)) : publicCases;
    if (!cases.length || cases.some(entry => !entry) || new Set(cases).size !== cases.length) {
      console.error('Choose each smoke case once. Available cases: ' + publicCases.map(entry => entry.id).join(', '));
      process.exitCode = 2;
      return;
    }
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

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main(process.argv.slice(2)).catch(() => {
    console.error('Unable to start the Chrome smoke run.');
    process.exitCode = 2;
  });
}
