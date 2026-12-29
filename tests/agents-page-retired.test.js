/**
 * The Agents page is retired: Home took its intro, its agents and its get-started
 * section (design-system/decisions/0023), and /agents now redirects home.
 *
 * These checks keep the page from coming back half-way:
 *   - the page component is deleted and no route, prerender entry or crawler list
 *     names it;
 *   - no showcase template links to /agents, and the shell's depth list and nav cue
 *     have no Agents entry;
 *   - the Agents-only i18n units are gone from all ten catalogs, while the Home
 *     planes that came from the page keep their agents.* ids and translations;
 *   - fsb-server no longer serves it as a marketing route, and a spawned server
 *     answers /agents, /agents/, /agents.html and /<locale>/agents with a 301 to
 *     the matching home. Shipped extensions still link to /agents (onboarding, the
 *     control panel's MCP guide), so the redirect is what they land on.
 *
 * Plain Node + assert + fs, and one spawned fsb-server on a free port with a
 * temporary database.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const net = require('net');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const ANGULAR = 'showcase/angular';
const ANGULAR_SRC = ANGULAR + '/src';
const SERVER_DIR = 'showcase/server';
const LOCALE_FILES = ['messages.xlf', 'messages.es.xlf', 'messages.de.xlf', 'messages.fr.xlf', 'messages.nb.xlf', 'messages.pt-BR.xlf', 'messages.id.xlf', 'messages.vi.xlf', 'messages.ru.xlf', 'messages.he.xlf', 'messages.ar.xlf', 'messages.ja.xlf',
  'messages.ko.xlf', 'messages.zh-CN.xlf', 'messages.zh-TW.xlf'];

let passed = 0;
let failed = 0;
function check(cond, label, detail) {
  if (cond) {
    passed += 1;
    console.log('PASS - ' + label);
  } else {
    failed += 1;
    console.log('FAIL - ' + label + (detail ? ' -- ' + detail : ''));
  }
}

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function listFiles(rel, extensions) {
  const out = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      const child = dir + '/' + entry.name;
      if (entry.isDirectory()) walk(child);
      else if (extensions.some((ext) => entry.name.endsWith(ext))) out.push(child);
    }
  };
  walk(rel);
  return out;
}

// ---- 1. the page, its routes and its crawler entries are gone ----

check(!fs.existsSync(path.join(ROOT, ANGULAR_SRC, 'app/pages/agents')), 'pages/agents is deleted');
{
  const routes = read(ANGULAR_SRC + '/app/app.routes.ts');
  const serverRoutes = read(ANGULAR_SRC + '/app/app.routes.server.ts');
  check(!/path:\s*'agents'/.test(routes) && !/pages\/agents/.test(routes), "app.routes.ts has no 'agents' route");
  check(!/path:\s*'agents'/.test(serverRoutes), "app.routes.server.ts has no 'agents' render mode");
  check(!/^\/agents$/m.test(read(ANGULAR + '/prerender-routes.txt')), 'prerender-routes.txt does not prerender /agents');
}
for (const rel of [
  ANGULAR + '/scripts/build-crawler-files.mjs',
  ANGULAR + '/scripts/crawler-locale-summaries.mjs',
  ANGULAR + '/scripts/smoke-crawler.mjs',
  ANGULAR + '/scripts/verify-hreflang.mjs',
  ANGULAR + '/scripts/verify-marketing-i18n-seo.mjs',
  ANGULAR + '/scripts/verify-video-seo.mjs',
  ANGULAR + '/scripts/audit-translation-completeness.mjs',
]) {
  check(!/['"`]\/?agents['"`]/.test(read(rel)), rel + ' lists no agents route');
}
{
  const lastmod = JSON.parse(read(ANGULAR + '/scripts/sitemap-lastmod.json'));
  check(!Object.prototype.hasOwnProperty.call(lastmod, '/agents'), 'sitemap-lastmod.json has no /agents entry');
  for (const rel of [ANGULAR + '/public/sitemap.xml', ANGULAR + '/public/llms.txt', ANGULAR + '/public/llms-full.txt',
    ANGULAR + '/scripts/llms.source.md', ANGULAR + '/scripts/llms-full.source.md']) {
    check(!/full-selfbrowsing\.com(\/[\w-]+)?\/agents\b/.test(read(rel)), rel + ' does not point to /agents');
  }
}

// ---- 2. nothing on the site links to it ----

{
  // The static form, the bound forms ([routerLink]="'/agents'", [routerLink]="['/agents']"),
  // a plain href, and the absolute URL in copy (FAQ answers are also structured data).
  const linkRe = /\[?routerLink\]?\s*=\s*"\s*\[?\s*'?\/agents(?:[/?#"'\]\s,]|$)|href\s*=\s*"\/agents[/?#"]|full-selfbrowsing\.com\/agents\b/;
  // Specs are skipped: they assert that no such link exists.
  const offenders = listFiles(ANGULAR_SRC, ['.html', '.ts'])
    .filter((rel) => !rel.endsWith('.spec.ts') && linkRe.test(read(rel)));
  check(offenders.length === 0, 'no showcase template or component links to /agents', 'found in: ' + offenders.join(', '));
}
{
  const shell = read(ANGULAR_SRC + '/app/layout/showcase-shell/showcase-shell.component.ts');
  const cueOrder = (shell.match(/CUE_ORDER[^=]*=\s*\[([^\]]*)\]/) || [null, null])[1];
  check(cueOrder !== null && !/'agents'/.test(cueOrder), "the shell's nav cue has no 'agents' entry");
  const depthPaths = (shell.match(/DEPTH_PATHS[^=]*=\s*\{([^}]*)\}/) || [null, null])[1];
  check(depthPaths !== null && !/agents/.test(depthPaths), 'agents is no longer a depth page');
}

// ---- 3. catalogs: Agents-only units are gone, the moved ones keep their ids ----

{
  const RETIRED_IDS = [
    'agents.meta.title', 'agents.meta.description', 'agents.og.imageAlt', 'agents.depth.aria', 'agents.depth.rail.aria',
    'agents.power.title', 'agents.skill.title', 'agents.connect.title', 'agents.try.title',
    'agents.schema.software.name', 'agents.schema.howTo.name', 'agents.hero.cta.install', 'agents.cta.install',
    'shell.nav.desktop.agents', 'shell.nav.mobile.agents', 'shell.footer.col.pages.agents', 'support.faq.links.agents',
    'concierge.footer.pages.agents', 'lattice.footer.pages.agents', 'phantomStream.footer.pages.agents',
    'home.hero.title', 'home.hero.subtitle', 'home.comparison.title', 'home.engine.title', 'home.cta.openSource.title',
  ];
  const KEPT_IDS = ['agents.hero.title', 'agents.hero.subtitle', 'agents.with.title', 'agents.cta.title',
    'agents.cta.installNow', 'agents.cta.seeSource', 'agents.cta.addToAgent', 'agents.flow.browser.label'];
  const leftovers = [];
  const missing = [];
  for (const file of LOCALE_FILES) {
    const xml = read(ANGULAR_SRC + '/locale/' + file);
    for (const id of RETIRED_IDS) if (xml.includes('<trans-unit id="' + id + '"')) leftovers.push(file + ':' + id);
    for (const id of KEPT_IDS) if (!xml.includes('<trans-unit id="' + id + '"')) missing.push(file + ':' + id);
  }
  check(leftovers.length === 0, 'retired Agents and old Home units are gone from all ten catalogs', leftovers.join(', '));
  check(missing.length === 0, 'the planes Home took from Agents keep their agents.* units in all ten catalogs', missing.join(', '));
}

// ---- 4. fsb-server: not a marketing route, redirected home ----

{
  const server = read(SERVER_DIR + '/server.js');
  const marketing = (server.match(/const marketingRoutes = new Set\(\[([\s\S]*?)\]\);/) || [null, null])[1];
  check(marketing !== null && !/'\/agents'/.test(marketing), 'server.js marketingRoutes has no /agents');
  const retired = (server.match(/const RETIRED_PAGE_ROUTES = new Set\(\[([^\]]*)\]\)/) || [null, null])[1];
  check(retired !== null && /'\/agents'/.test(retired) && /'\/agents\.html'/.test(retired),
    'server.js redirects /agents and /agents.html with the retired pages');
}

function withTimeout(promise, ms, label) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(label + ' timed out')), ms); }),
  ]).finally(() => clearTimeout(timer));
}

function httpRequest(port, method, urlPath) {
  return withTimeout(new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: urlPath, headers: { Connection: 'close' }, agent: false }, (res) => {
      res.resume();
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers }));
    });
    req.on('error', reject);
    req.end();
  }), 5000, method + ' ' + urlPath);
}

function reservePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close((error) => (error ? reject(error) : resolve(port)));
    });
  });
}

function stopChild(child) {
  return new Promise((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) return resolve();
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch (_) { /* already gone */ }
      resolve();
    }, 3000);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
    try { child.kill('SIGTERM'); } catch (_) { resolve(); }
  });
}

// Starts showcase/server/server.js on a free port with a temporary database and waits
// for its startup line; a port taken between the probe and the listen gets a retry.
async function startShowcaseServer(tempDir) {
  let lastOutput = '';
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const port = await reservePort();
    const child = spawn(process.execPath, ['server.js'], {
      cwd: path.join(ROOT, SERVER_DIR),
      env: { ...process.env, PORT: String(port), DB_PATH: path.join(tempDir, 'agents-' + attempt + '.db') },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    const ready = await new Promise((resolve) => {
      const timer = setTimeout(() => resolve(false), 10000);
      const onData = (chunk) => {
        output += chunk;
        if (!output.includes('[FSB Server] Running on http://localhost:')) return;
        clearTimeout(timer);
        resolve(true);
      };
      child.stdout.on('data', onData);
      child.stderr.on('data', onData);
      child.once('exit', () => { clearTimeout(timer); resolve(false); });
      child.once('error', () => { clearTimeout(timer); resolve(false); });
    });
    if (ready) return { child, port };
    lastOutput = output;
    await stopChild(child);
  }
  throw new Error('showcase server did not start:\n' + lastOutput);
}

async function checkSpawnedServer() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fsb-agents-retired-'));
  let server = null;
  try {
    server = await startShowcaseServer(tempDir);
    const { port } = server;
    for (const [from, to] of [
      ['/agents', '/'],
      ['/agents/', '/'],
      ['/agents.html', '/'],
      ['/agents?from=onboarding', '/'],
      ['/agents#works-with', '/'],
      ['/de/agents', '/de'],
      ['/zh-TW/agents/', '/zh-TW'],
    ]) {
      const res = await httpRequest(port, 'GET', from);
      check(res.status === 301 && res.headers.location === to, 'GET ' + from + ' is a 301 to ' + to,
        'got ' + res.status + ' ' + res.headers.location);
    }
    const head = await httpRequest(port, 'HEAD', '/agents');
    check(head.status === 301 && head.headers.location === '/', 'HEAD /agents is a 301 to /',
      'got ' + head.status + ' ' + head.headers.location);
    for (const similar of ['/agents-x', '/agentsx']) {
      const res = await httpRequest(port, 'GET', similar);
      check(res.status !== 301, 'GET ' + similar + ' is not redirected home', 'got ' + res.status);
    }
    const dashboard = await httpRequest(port, 'GET', '/dashboard');
    check(dashboard.status === 301 && dashboard.headers.location === '/', 'GET /dashboard still redirects home',
      'got ' + dashboard.status + ' ' + dashboard.headers.location);
  } finally {
    if (server) await stopChild(server.child);
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

checkSpawnedServer()
  .catch((error) => check(false, 'the spawned fsb-server answers the redirect checks', error && error.stack))
  .finally(() => {
    console.log('\n' + passed + ' passed, ' + failed + ' failed');
    if (failed > 0) {
      console.log('\nSome Agents page retirement checks FAILED');
      process.exit(1);
    }
    console.log('\nAll Agents page retirement checks PASSED');
  });
