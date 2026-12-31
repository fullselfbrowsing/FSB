#!/usr/bin/env node
/**
 * Safari build transform.
 *
 * Package the shared extension sources for Safari with native MCP transport.
 * Safari has no offscreen document, so what Chrome runs in one is loaded into
 * the worker: the autopilot's provider calls and what joins them to the loop,
 * and the host of voice input, which hears through FSB's Mac app there.
 *
 * Usage:
 *   node scripts/build-safari.mjs [--out=build/safari]
 */

import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, statSync, rmSync, copyFileSync } from 'node:fs';
import { join, dirname, resolve, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const EXT_ROOT = join(ROOT, 'extension');

// ---------------------------------------------------------------------------
// Permission policy.
//
// ALLOWLIST-DRIVEN ON PURPOSE. Every permission in extension/manifest.json must
// appear in exactly one of these two lists. An unclassified permission is a
// hard error, so adding one to the Chrome manifest without deciding what Safari
// should do breaks the Safari build immediately instead of silently shipping a
// permission Safari ignores.
// ---------------------------------------------------------------------------

const PERMISSIONS_KEEP = [
  'activeTab', 'scripting', 'storage', 'unlimitedStorage', 'tabs',
  'windows', 'webNavigation', 'alarms', 'clipboardWrite',
  'nativeMessaging' // Chrome uses it for the native host; Safari for the container app.
];

const PERMISSIONS_DROP = [
  'debugger',       // No CDP in Safari at all; the adapter installs a rejecting shim.
  'offscreen',      // No offscreen documents in Safari: the worker runs what Chrome's holds.
  'search',         // No chrome.search in Safari: where the bar cannot be drawn, the icon opens the Control Panel.
  'system.memory'   // Chrome-proprietary.
];

// Optional permissions are classified the same way. None is kept so far.
const OPTIONAL_PERMISSIONS_KEEP = [];
const OPTIONAL_PERMISSIONS_DROP = [
  'identity'        // No chrome.identity in Safari, so no "Sign in with OpenRouter": a key is pasted.
];

// Added even if the Chrome manifest ever drops it: the Safari MCP transport and
// upload_file both depend on the container app.
const PERMISSIONS_ADD = ['nativeMessaging'];

// Safari baseline.
const SAFARI_MIN_VERSION = '18.0';

const MCP_BRIDGE_URL = 'ws://localhost:7225';

// extension/assets/safari-toolbar-<size>.png. 16/32 and 19/38 are the
// toolbar's 1x and 2x, depending on the macOS version; utils/action-icon.js
// draws its animated frames from the 16 and 32.
export const SAFARI_TOOLBAR_ICON_SIZES = [16, 19, 32, 38, 48, 64];
// The Extensions settings page uses manifest.icons, not action.default_icon.
export const SAFARI_SETTINGS_ICON_SIZES = [16, 48, 128];
export const SAFARI_ICON_SIZES = [...new Set([
  ...SAFARI_TOOLBAR_ICON_SIZES, ...SAFARI_SETTINGS_ICON_SIZES
])];

// Paths never copied into the Safari build, with the reason each is excluded.
// tests/safari-source-parity.test.js asserts this list is exhaustive.
const EXCLUDE = [
  // Chrome's offscreen document and the sources of its bundles. Safari's
  // worker loads dist/offscreen/pi-host.js itself (WORKER_LOADS).
  'offscreen',
  // Replay's host, which needs that document.
  'dist/offscreen/lattice-host.js',
  // Source of dist/pi/agent.js, which the worker loads.
  'pi',
  // The voice lock's engine, model and licence texts. It runs in the offscreen
  // document. Without the model, Safari's Control Panel leaves the setting out.
  'dist/voice',
  'assets/voice',
  'lib/licenses/voice'
];

// The files inside an excluded folder that Safari needs after all, with the
// reason. The shared worker loads each by itself (background.js), so it ships
// as it is.
const KEEP = [
  // The host of voice input: it finds the sentences in what the microphone
  // hears. Chrome runs it in the offscreen document, Safari in the worker,
  // where FSB's Mac app is its microphone (utils/native-mic.js).
  'offscreen/voice-host.js'
];

// Safari-only modules, inlined into the worker ahead of background.js. Each
// sets a global the shared worker looks for, and must do so before it runs.
// `info` is the module's own key in BUILD-INFO.json, kept for older readers.
export const WORKER_MODULES = [
  {
    path: 'ws/mcp-native-transport.js', info: 'nativeTransportSha256',
    label: 'ws/mcp-native-transport.js -- defines FsbNativeBridgeSocket, which\n// ws/mcp-bridge-client.js resolves off the global in _createSocket().'
  },
  {
    path: 'utils/native-file-reader.js', info: 'nativeFileReaderSha256',
    label: 'utils/native-file-reader.js -- defines FsbNativeFileReader, used by\n// executeUploadFile() when caps.cdp is false.'
  },
  {
    path: 'utils/native-mic.js',
    label: 'utils/native-mic.js -- defines FsbNativeMic and fsbNativeMic: the Mac\'s\n// microphone through the app, for voice input and the Control Panel\'s test.'
  },
  {
    path: 'utils/port-pair.js',
    label: 'utils/port-pair.js -- defines FsbPortPair, which joins the autopilot\'s loop\n// to its provider host below (ai/agent-loop-pi.js).'
  },
  {
    path: 'utils/worker-awake.js',
    label: 'utils/worker-awake.js -- defines FsbWorkerAwake, which sees to it that a\n// running task has a page that keeps this worker loaded.'
  }
];

// Bundles the worker loads as it starts, after those modules. A worker can
// load a script only while it starts, so they cannot wait for the first task.
export const WORKER_LOADS = [
  {
    path: 'dist/offscreen/pi-host.js',
    label: 'The autopilot\'s provider calls (pi-ai). Chrome loads this bundle in its\n// offscreen document. Safari has none, so they run in the worker.',
    failed: 'Failed to load the autopilot provider host:'
  }
];

// ---------------------------------------------------------------------------
// transformManifest -- pure, exported for tests
// ---------------------------------------------------------------------------

export function transformManifest(manifest) {
  const out = JSON.parse(JSON.stringify(manifest));
  const declared = out.permissions ?? [];

  const unknown = declared.filter(
    (p) => !PERMISSIONS_KEEP.includes(p) && !PERMISSIONS_DROP.includes(p)
  );
  if (unknown.length) {
    throw new Error(
      `build-safari: unclassified permission(s): ${unknown.join(', ')}. ` +
      'Add each to PERMISSIONS_KEEP or PERMISSIONS_DROP in scripts/build-safari.mjs ' +
      'so the Safari behaviour is an explicit decision.'
    );
  }

  out.permissions = declared.filter((p) => !PERMISSIONS_DROP.includes(p));
  for (const p of PERMISSIONS_ADD) {
    if (!out.permissions.includes(p)) out.permissions.push(p);
  }

  const optional = out.optional_permissions ?? [];
  const unknownOptional = optional.filter(
    (p) => !OPTIONAL_PERMISSIONS_KEEP.includes(p) && !OPTIONAL_PERMISSIONS_DROP.includes(p)
  );
  if (unknownOptional.length) {
    throw new Error(
      `build-safari: unclassified optional permission(s): ${unknownOptional.join(', ')}. ` +
      'Add each to OPTIONAL_PERMISSIONS_KEEP or OPTIONAL_PERMISSIONS_DROP in scripts/build-safari.mjs.'
    );
  }
  const keptOptional = optional.filter((p) => !OPTIONAL_PERMISSIONS_DROP.includes(p));
  if (keptOptional.length) out.optional_permissions = keptOptional;
  else delete out.optional_permissions;

  // Safari has no side panel. The toolbar icon opens the bar on the page.
  delete out.side_panel;

  // Safari tints any toolbar icon it detects as grayscale, and the black-and-
  // white icon*.png tiles came out as a solid square. The toolbar gets Chrome's
  // own rounded tile with a rim: its outermost pixel moves 16% toward FSB
  // orange, just enough color for Safari to show the tile as drawn
  // (scripts/generate-safari-toolbar-icons.mjs). Settings also tints grayscale
  // icons, so its manifest.icons must use the rimmed assets too.
  out.icons = Object.fromEntries(
    SAFARI_SETTINGS_ICON_SIZES.map((size) => [String(size), `assets/safari-toolbar-${size}.png`])
  );
  out.action = {
    ...(out.action ?? {}),
    default_icon: Object.fromEntries(
      SAFARI_TOOLBAR_ICON_SIZES.map((size) => [String(size), `assets/safari-toolbar-${size}.png`])
    )
  };
  delete out.action.default_popup;

  // A path left out of the payload must not be web-accessible either.
  if (Array.isArray(out.web_accessible_resources)) {
    out.web_accessible_resources = out.web_accessible_resources
      .map((entry) => ({
        ...entry,
        resources: (entry.resources ?? []).filter((r) => !isExcluded(r))
      }))
      .filter((entry) => (entry.resources ?? []).length > 0);
  }

  // Preserve HTTP(S) for site capabilities and the extension's script policy for the vault.
  const pagePolicy = out.content_security_policy?.extension_pages || "script-src 'self'; object-src 'self';";
  out.content_security_policy = {
    ...(out.content_security_policy ?? {}),
    extension_pages: pagePolicy.replace(/;?\s*$/, '; ') +
      `connect-src 'self' ${MCP_BRIDGE_URL} http: https: ws: wss:`
  };

  out.browser_specific_settings = {
    ...(out.browser_specific_settings ?? {}),
    safari: { strict_min_version: SAFARI_MIN_VERSION }
  };

  return out;
}

// ---------------------------------------------------------------------------
// buildSafari
// ---------------------------------------------------------------------------

function isExcluded(rel) {
  const norm = rel.split(sep).join('/');
  if (KEEP.includes(norm)) return false;
  return EXCLUDE.some((ex) => norm === ex || norm.startsWith(ex + '/'));
}

// A folder that holds a kept file is walked, and only what is kept leaves it.
const holdsKept = (rel) => KEEP.some((kept) => kept.startsWith(rel.split(sep).join('/') + '/'));

function walk(dir, base, out = []) {
  for (const name of readdirSync(dir).sort()) {
    if (name === 'node_modules' || name.startsWith('.')) continue;
    const abs = join(dir, name);
    const rel = relative(base, abs);
    const folder = statSync(abs).isDirectory();
    if (isExcluded(rel) && !(folder && holdsKept(rel))) continue;
    if (folder) walk(abs, base, out);
    else if (!name.endsWith('.map')) out.push(rel);
  }
  return out;
}

// Safari reports runtime.getURL() with an uppercase installation UUID but
// sender.origin with a lowercase UUID. Change only the generated Safari vault;
// Chrome's source and exact origin comparisons remain untouched. Fail the build
// if the upstream guard changes, rather than silently shipping an unfixed guard.
export function transformVaultService(source) {
  const guard = `    const ownOrigin = ownBase.replace(/\\/$/, '');
    if (url.protocol + '//' + url.host !== ownOrigin) return null;
    if (typeof sender.origin === 'string' && sender.origin !== ownOrigin) return null;`;
  if (source.split(guard).length !== 2) {
    throw new Error('build-safari: expected exactly one vault origin guard; review the Safari host normalization');
  }
  return source.replace(guard, `    // Safari-only build: normalize the installation host, never the page path.
    const normalizeOrigin = (value) => value.replace(
      /^(safari-web-extension:\\/\\/)([^/:?#@]+)$/,
      (_match, scheme, host) => scheme + host.toLowerCase()
    );
    const ownOrigin = normalizeOrigin(ownBase.replace(/\\/$/, ''));
    if (url.username || url.password) return null;
    if (normalizeOrigin(url.protocol + '//' + url.host) !== ownOrigin) return null;
    if (typeof sender.origin === 'string' && normalizeOrigin(sender.origin) !== ownOrigin) return null;`);
}

export function buildSafari(opts = {}) {
  const src = opts.root ? resolve(ROOT, opts.root) : EXT_ROOT;
  const out = opts.out ? resolve(ROOT, opts.out) : join(ROOT, 'build', 'safari');
  const warnings = [];

  const adapterPath = join(src, 'utils', 'platform-adapter.js');
  if (!existsSync(adapterPath)) {
    throw new Error('build-safari: extension/utils/platform-adapter.js not found');
  }
  const adapterSrc = readFileSync(adapterPath, 'utf8');

  const modules = WORKER_MODULES.map((module) => {
    const modulePath = join(src, module.path);
    if (!existsSync(modulePath)) throw new Error(`build-safari: extension/${module.path} not found`);
    return { ...module, src: readFileSync(modulePath, 'utf8') };
  });
  for (const load of WORKER_LOADS) {
    // A bundle that is missing would leave the autopilot unable to call a model.
    if (!existsSync(join(src, load.path))) {
      throw new Error(`build-safari: extension/${load.path} not found; run \`npm run build\` first`);
    }
  }
  for (const kept of KEEP) {
    if (!existsSync(join(src, kept))) throw new Error(`build-safari: extension/${kept} not found`);
  }

  if (existsSync(out)) rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });

  const files = walk(src, src);
  let copied = 0;

  for (const rel of files) {
    const from = join(src, rel);
    const to = join(out, rel);
    mkdirSync(dirname(to), { recursive: true });

    if (rel === 'manifest.json') {
      const manifest = JSON.parse(readFileSync(from, 'utf8'));
      writeFileSync(to, JSON.stringify(transformManifest(manifest), null, 2) + '\n');
    } else if (rel === 'background.js') {
      writeFileSync(to, transformBackground(readFileSync(from, 'utf8'), {
        adapter: adapterSrc,
        modules,
        loads: WORKER_LOADS
      }));
    } else if (rel === 'vault/vault-service.js') {
      writeFileSync(to, transformVaultService(readFileSync(from, 'utf8')));
    } else {
      copyFileSync(from, to);
    }
    copied += 1;
  }

  let sourceCommit = 'unknown';
  try {
    sourceCommit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, stdio: 'pipe' })
      .toString().trim();
  } catch {
    warnings.push('git rev-parse failed; BUILD-INFO.sourceCommit is "unknown"');
  }

  writeFileSync(join(out, 'BUILD-INFO.json'), JSON.stringify({
    generator: 'scripts/build-safari.mjs',
    sourceCommit,
    generatedAt: new Date().toISOString(),
    adapterSha256: sha256(adapterSrc),
    ...Object.fromEntries(modules.filter((module) => module.info).map((module) => [module.info, sha256(module.src)])),
    inlinedModules: Object.fromEntries(modules.map((module) => [module.path, sha256(module.src)])),
    workerLoads: WORKER_LOADS.map((load) => load.path),
    strippedPermissions: PERMISSIONS_DROP,
    strippedOptionalPermissions: OPTIONAL_PERMISSIONS_DROP,
    addedPermissions: PERMISSIONS_ADD,
    excluded: EXCLUDE,
    keptFromExcluded: KEEP,
    transformedFiles: ['manifest.json', 'background.js', 'vault/vault-service.js'],
    fileCount: copied
  }, null, 2) + '\n');

  return { files: copied, out, warnings };
}

const sha256 = (text) => createHash('sha256').update(text).digest('hex');

/** Install the platform and native transport before the shared worker registers listeners. */
export function transformBackground(source, opts) {
  const adapterSrc = opts.adapter;
  const modules = opts.modules || [];
  const loads = opts.loads || [];
  const preamble = [
    '// ---------------------------------------------------------------------------',
    '// SAFARI BUILD PREAMBLE -- generated by scripts/build-safari.mjs. Do not edit.',
    '//',
    '// extension/utils/platform-adapter.js is inlined here, ahead of the shared',
    '// worker, so the platform flag is set and install() puts the Safari shims in',
    '// place before ANY listener registers -- which matters because the file',
    '// registers debugger.onEvent and debugger.onDetach handlers at top level.',
    '// background.js then loads the adapter again as a script import. The flag',
    '// makes that second copy detect Safari too, and nothing calls install() again.',
    '// ---------------------------------------------------------------------------',
    'globalThis.__FSB_FORCE_PLATFORM__ = "safari";',
    '',
    adapterSrc,
    '',
    'globalThis.FsbPlatform.install();',
    '',
    '// Safari-only modules, inlined for the same reason as the adapter: they must',
    '// register their globals BEFORE background.js runs, and adding script-import',
    '// lines to the Chrome source would break the 325/322 count pins.',
    ...modules.flatMap((m) => ['', '// ' + m.label, m.src]),
    ...loads.flatMap((load) => [
      '',
      '// ' + load.label,
      `try { importScripts(${JSON.stringify(load.path)}); } catch (e) { console.error(${JSON.stringify('[FSB] ' + load.failed)}, e.message); }`
    ]),
    '// --------------------------- END SAFARI PREAMBLE ---------------------------',
    ''
  ].join('\n');

  return preamble + source;
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const outArg = process.argv.slice(2).find((a) => a.startsWith('--out='));
  try {
    const res = buildSafari({ out: outArg ? outArg.slice(6) : undefined });
    for (const w of res.warnings) console.warn(`build-safari: WARN ${w}`);
    console.log(`build-safari: OK (${res.files} files -> ${relative(ROOT, res.out)})`);
  } catch (err) {
    console.error(`build-safari: FAILED\n  ${err.message}`);
    process.exit(1);
  }
}
