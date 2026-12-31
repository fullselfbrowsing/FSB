// A measuring rig that shares nothing with the FSB in daily use: a copy of the
// extension and of the MCP server build that talk on ports of their own, a
// throwaway Chrome for Testing profile, a scratch home directory (so the
// pairing in ~/.fsb is never read or written) and, unless asked otherwise, no
// network beyond this machine.
//
// scripts/perf/mcp-bench.mjs --rig uses it. Branded Chrome ignores
// --load-extension, so the rig needs Chrome for Testing or Chromium: set
// FSB_CHROME_BIN, or have one in ~/.cache/puppeteer/chrome.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export const RIG_BRIDGE_PORT = 7325;
export const RIG_HEALTH_PORT = 7326;

// Replaces one piece of text that must be there exactly once, so a build whose
// layout changed fails here and not as a rig that quietly dials the real port.
function replaceOnce(file, from, to) {
  const text = fs.readFileSync(file, 'utf8');
  const found = text.split(from).length - 1;
  if (found !== 1) throw new Error(`${path.relative(repoRoot, file)}: expected "${from}" once, found it ${found} times`);
  fs.writeFileSync(file, text.replace(from, to));
}

function portIsFree(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.listen(port, '127.0.0.1', () => server.close(() => resolve(true)));
  });
}

export function findRigChrome() {
  if (process.env.FSB_CHROME_BIN) {
    if (!fs.existsSync(process.env.FSB_CHROME_BIN)) throw new Error(`FSB_CHROME_BIN names no file: ${process.env.FSB_CHROME_BIN}`);
    return process.env.FSB_CHROME_BIN;
  }
  const cache = path.join(os.homedir(), '.cache', 'puppeteer', 'chrome');
  const tails = [
    ['chrome-mac-arm64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'],
    ['chrome-mac-x64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'],
    ['chrome-linux64', 'chrome'],
  ];
  const versions = fs.existsSync(cache) ? fs.readdirSync(cache).sort().reverse() : [];
  for (const version of versions) {
    for (const tail of tails) {
      const file = path.join(cache, version, ...tail);
      if (fs.existsSync(file)) return file;
    }
  }
  for (const file of ['/usr/bin/chromium', '/usr/bin/chromium-browser']) {
    if (fs.existsSync(file)) return file;
  }
  throw new Error('No Chrome for Testing or Chromium found. Set FSB_CHROME_BIN (branded Chrome cannot load an unpacked extension).');
}

// A copy of the extension that dials `bridgePort` and never the bridge in daily
// use. With no server there, as on the default port, it reaches nothing.
export function copyExtension({ to, tree = repoRoot, bridgePort = 9 }) {
  fs.cpSync(path.join(tree, 'extension'), to, { recursive: true });
  replaceOnce(path.join(to, 'ws', 'mcp-bridge-client.js'),
    "const MCP_BRIDGE_URL = 'ws://localhost:7225';", `const MCP_BRIDGE_URL = 'ws://localhost:${bridgePort}';`);
  return to;
}

// Copies the extension and the server build of `tree` into `dir` and points
// both at the rig's ports. Returns what a caller needs to start the server.
export async function buildRig({ dir, tree = repoRoot, bridgePort = RIG_BRIDGE_PORT, healthPort = RIG_HEALTH_PORT } = {}) {
  if (!dir) throw new Error('buildRig needs a directory');
  for (const port of [bridgePort, healthPort]) {
    if (port === 7225 || port === 7226) throw new Error('The rig never uses ports 7225 and 7226.');
    if (!(await portIsFree(port))) throw new Error(`Port ${port} is taken. Is another rig still running?`);
  }
  const extensionDir = path.join(dir, 'extension');
  const serverRoot = path.join(dir, 'mcp');
  const home = path.join(dir, 'home');
  for (const stale of [extensionDir, serverRoot, home, path.join(dir, 'profile')]) fs.rmSync(stale, { recursive: true, force: true });
  fs.mkdirSync(home, { recursive: true });

  copyExtension({ to: extensionDir, tree, bridgePort });

  const serverSource = path.join(tree, 'mcp');
  if (!fs.existsSync(path.join(serverSource, 'build', 'index.js'))) throw new Error(`${serverSource} has no build; run npm run build in mcp first.`);
  fs.mkdirSync(serverRoot, { recursive: true });
  for (const name of fs.readdirSync(serverSource)) {
    if (name === 'build') fs.cpSync(path.join(serverSource, name), path.join(serverRoot, name), { recursive: true });
    // Read at run time only: the modules, the tool definitions, the data.
    else if (['node_modules', 'ai', 'data', 'assets', 'package.json'].includes(name)) {
      const from = name === 'node_modules' && !fs.existsSync(path.join(serverSource, name))
        ? path.join(repoRoot, 'mcp', 'node_modules') : path.join(serverSource, name);
      fs.symlinkSync(from, path.join(serverRoot, name));
    }
  }
  replaceOnce(path.join(serverRoot, 'build', 'bridge.js'), 'options.port ?? 7225', `options.port ?? ${bridgePort}`);
  replaceOnce(path.join(serverRoot, 'build', 'version.js'), 'FSB_EXTENSION_BRIDGE_PORT = 7225', `FSB_EXTENSION_BRIDGE_PORT = ${bridgePort}`);
  replaceOnce(path.join(serverRoot, 'build', 'native-host', 'constants.js'), 'NATIVE_HOST_SERVICE_PORT = 7226', `NATIVE_HOST_SERVICE_PORT = ${healthPort}`);

  return {
    dir,
    extensionDir,
    serverPath: path.join(serverRoot, 'build', 'index.js'),
    // The server keeps its pairing and its notes under the home directory, and
    // would refresh an installed local helper: neither may touch the real ones.
    env: { HOME: home, USERPROFILE: home, FSB_NATIVE_HOST_AUTO: '0' },
    bridgePort,
  };
}

// Starts Chrome for Testing with the rig's extension. `worker(expression)`
// evaluates in the extension's service worker.
export async function launchRigChrome({ dir, extensionDir, headed = false, online = false, allowHosts = [], chromePath = findRigChrome() }) {
  const WebSocketClient = globalThis.WebSocket ?? require(path.join(repoRoot, 'mcp', 'node_modules', 'ws'));
  const profile = path.join(dir, 'profile');
  fs.mkdirSync(profile, { recursive: true });
  const args = [
    `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1',
    '--no-first-run', '--no-default-browser-check', '--use-mock-keychain', '--password-store=basic', '--lang=en-US',
    '--window-size=1366,900', '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding', `--disable-extensions-except=${extensionDir}`, `--load-extension=${extensionDir}`,
  ];
  if (!headed) args.push('--headless=new');
  // Nothing but this machine answers: the fixtures are local, and a test
  // browser has no business calling FSB's servers. allowHosts names the
  // public pages a probe reads; every other host stays out of reach.
  const reachable = ['localhost', '127.0.0.1', ...allowHosts.filter((host) => /^[a-z0-9.-]+$/i.test(host))];
  if (!online) args.push(`--host-resolver-rules=MAP * ~NOTFOUND, ${reachable.map((host) => `EXCLUDE ${host}`).join(', ')}`);
  args.push('about:blank');
  const child = spawn(chromePath, args, { stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-4000); });

  let endpoint = null;
  for (const deadline = Date.now() + 30000; !endpoint && Date.now() < deadline;) {
    if (child.exitCode !== null) throw new Error(`Chrome exited while starting: ${stderr}`);
    const file = path.join(profile, 'DevToolsActivePort');
    if (fs.existsSync(file)) {
      const [port, pathPart] = fs.readFileSync(file, 'utf8').trim().split('\n');
      if (port && pathPart) endpoint = `ws://127.0.0.1:${port}${pathPart}`;
    }
    if (!endpoint) await sleep(100);
  }
  if (!endpoint) { child.kill('SIGKILL'); throw new Error(`Chrome did not open its debugging port within 30 seconds: ${stderr}`); }

  const ws = new WebSocketClient(endpoint);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', () => reject(new Error('Could not reach Chrome\'s debugging port')), { once: true });
  });
  let nextId = 1;
  const waiting = new Map();
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    const entry = message.id ? waiting.get(message.id) : null;
    if (!entry) return;
    waiting.delete(message.id);
    if (message.error) entry.reject(new Error(message.error.message));
    else entry.resolve(message.result);
  });
  const cdp = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const id = nextId++;
    waiting.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  });

  // Chrome for Testing runs workers of its own, so FSB's is told apart by its
  // script and by having the extension APIs. It can restart, so it is found
  // again for every evaluation.
  const worker = async (expression) => {
    for (let i = 0; i < 150; i++) {
      const { targetInfos } = await cdp('Target.getTargets');
      const candidates = targetInfos.filter((info) => info.type === 'service_worker' && /^chrome-extension:\/\/[a-p]{32}\/background\.js$/.test(info.url));
      for (const target of candidates) {
        const { sessionId } = await cdp('Target.attachToTarget', { targetId: target.targetId, flatten: true });
        try {
          const ready = await cdp('Runtime.evaluate', {
            expression: "typeof chrome === 'object' && !!chrome.storage && /full-selfbrowsing/.test(chrome.runtime.getManifest().homepage_url || '')",
            returnByValue: true,
          }, sessionId);
          if (ready.result?.value !== true) continue;
          const result = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId);
          if (result.exceptionDetails) throw new Error(`Worker evaluation failed: ${result.exceptionDetails.exception?.description || result.exceptionDetails.text}`);
          return result.result.value;
        } finally {
          await cdp('Target.detachFromTarget', { sessionId }).catch(() => {});
        }
      }
      await sleep(100);
    }
    throw new Error('The extension\'s service worker did not start.');
  };

  const close = async () => {
    try { ws.close(); } catch (_) { /* already closed */ }
    if (child.exitCode === null) {
      child.kill('SIGTERM');
      await Promise.race([new Promise((resolve) => child.once('exit', resolve)), sleep(3000)]);
      if (child.exitCode === null) child.kill('SIGKILL');
    }
  };
  try {
    // FSB's server is a dead local port here. Usage reporting stays at its
    // default (on): opting out would switch off the token ledger, which is
    // part of what a call costs for most users. Nothing can be sent anyway.
    await worker(`(async () => {
      await chrome.storage.local.set({ serverUrl: 'http://127.0.0.1:9', captchaSolverEnabled: false });
      return true;
    })()`);
    const version = await cdp('Browser.getVersion');
    return { worker, cdp, close, version: version.product, headed };
  } catch (error) {
    await close();
    throw error;
  }
}
