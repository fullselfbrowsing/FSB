'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execSync } = require('child_process');
const { pathToFileURL } = require('url');
const { releaseDocParityChecks } = require('./helpers/release-doc-parity');
const { checkToolCountDocs, TOOL_COUNT_MARKERS } = require('./helpers/tool-count-docs');

let passed = 0;
let failed = 0;

function assert(cond, msg) {
  if (cond) {
    passed++;
    console.log('  PASS:', msg);
  } else {
    failed++;
    console.error('  FAIL:', msg);
  }
}

function assertEqual(actual, expected, msg) {
  assert(actual === expected, `${msg} (expected: ${expected}, got: ${actual})`);
}

const repoRoot = path.resolve(__dirname, '..');
const prePhase57MessageTypes = [
  'mcp:start-automation', 'mcp:stop-automation', 'mcp:get-status',
  'mcp:get-task-snapshot', 'mcp:trigger', 'mcp:stop-trigger',
  'mcp:get-trigger-status', 'mcp:list-triggers', 'mcp:start-visual-session',
  'mcp:end-visual-session', 'mcp:execute-action', 'mcp:go-back',
  'mcp:get-dom', 'mcp:get-tabs', 'mcp:get-site-guides',
  'mcp:get-page-snapshot', 'mcp:get-memory', 'mcp:get-config',
  'mcp:read-page', 'mcp:list-sessions', 'mcp:get-session', 'mcp:get-logs',
  'mcp:search-memory', 'mcp:create-agent', 'mcp:list-agents',
  'mcp:run-agent', 'mcp:stop-agent', 'mcp:delete-agent', 'mcp:toggle-agent',
  'mcp:get-agent-stats', 'mcp:get-agent-history', 'mcp:list-credentials',
  'mcp:fill-credential', 'mcp:list-payments', 'mcp:use-payment-method',
  'mcp:capabilities-search', 'mcp:capabilities-invoke', 'agent:register',
  'agent:release', 'agent:status',
];
const prePhase61ExtensionPermissions = [
  'activeTab', 'scripting', 'storage', 'unlimitedStorage', 'tabs', 'windows',
  'sidePanel', 'debugger', 'webNavigation', 'alarms', 'clipboardWrite',
  'offscreen', 'system.memory',
];
const phase63ExtensionPermissions = [
  'activeTab', 'scripting', 'storage', 'unlimitedStorage', 'tabs', 'windows',
  'sidePanel', 'debugger', 'webNavigation', 'alarms', 'notifications', 'clipboardWrite',
  'offscreen', 'nativeMessaging', 'system.memory',
];
const phase63ExactProductionDependencies = Object.freeze({
  '@modelcontextprotocol/sdk': '1.29.0',
  'smol-toml': '1.6.1',
  'strip-json-comments': '5.0.3',
  ws: '8.19.0',
  yaml: '2.8.3',
  zod: '3.25.76',
});
const phase63BundleDependencies = Object.freeze([
  '@modelcontextprotocol/sdk',
  'smol-toml',
  'strip-json-comments',
  'ws',
  'yaml',
  'zod',
]);
const phase63NativeSourceFiles = Object.freeze([
  'bootstrap.ts',
  'constants.ts',
  'daemon.ts',
  'entry.ts',
  'index.ts',
  'platform.ts',
  'protocol.ts',
  'runtime-layout.ts',
]);
const phase63NativeCompiledFiles = Object.freeze(
  phase63NativeSourceFiles.map((entry) => entry.replace(/\.ts$/u, '.js')),
);
const phase63InstallSourceFiles = Object.freeze([
  'browser.ts',
  'index.ts',
  'platform.ts',
  'runtime.ts',
  'types.ts',
]);
const phase63InstallCompiledFiles = Object.freeze(
  phase63InstallSourceFiles.map((entry) => entry.replace(/\.ts$/u, '.js')),
);
const prePhase61ContentScripts = [
  {
    matches: ['<all_urls>'],
    js: ['canvas-interceptor.js'],
    run_at: 'document_start',
    world: 'MAIN',
  },
];
const phase59ExtErrorCodes = [
  'agent_provider_offline',
  'bridge_topology_changed',
  'ext_unauthorized',
  'invalid_ext_request',
  'ext_request_timeout',
];
const phase60AdapterMethods = ['detect', 'buildSpawn', 'parseEvents', 'kill', 'caps'];

function readText(relativePath) {
  return fs.readFileSync(path.join(repoRoot, relativePath), 'utf8');
}

function readJson(relativePath) {
  return JSON.parse(readText(relativePath));
}

function sha256(relativePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(path.join(repoRoot, relativePath))).digest('hex');
}

function dependencyNameFromLockPath(lockPath) {
  const match = lockPath.match(/(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+)$/);
  return match ? match[1] : null;
}

function resolveLockedDependencyPath(lock, fromPackagePath, dependencyName) {
  let current = fromPackagePath;
  while (true) {
    const candidate = current
      ? `${current}/node_modules/${dependencyName}`
      : `node_modules/${dependencyName}`;
    if (lock.packages[candidate]) return candidate;
    if (!current) break;
    const parentNodeModules = current.lastIndexOf('/node_modules/');
    current = parentNodeModules === -1 ? '' : current.slice(0, parentNodeModules);
  }
  return null;
}

function deriveProductionLockRows(lock) {
  const root = lock.packages[''];
  const queue = Object.keys(root.dependencies || {})
    .sort()
    .map((name) => resolveLockedDependencyPath(lock, '', name));
  const seen = new Set();
  while (queue.length > 0) {
    const lockPath = queue.shift();
    if (!lockPath || seen.has(lockPath)) continue;
    seen.add(lockPath);
    const entry = lock.packages[lockPath];
    for (const name of [...new Set([
      ...Object.keys(entry.dependencies || {}),
      ...Object.keys(entry.optionalDependencies || {}),
    ])].sort()) {
      queue.push(resolveLockedDependencyPath(lock, lockPath, name));
    }
  }
  return [...seen].sort().map((lockPath) => {
    const entry = lock.packages[lockPath];
    return {
      path: lockPath,
      name: dependencyNameFromLockPath(lockPath),
      version: entry.version,
      integrity: entry.integrity,
    };
  });
}

function recursivelyListFiles(relativeRoot) {
  const files = [];
  const absoluteRoot = path.join(repoRoot, relativeRoot);
  function visit(absoluteDirectory, relativeDirectory) {
    for (const name of fs.readdirSync(absoluteDirectory).sort()) {
      const absolutePath = path.join(absoluteDirectory, name);
      const relativePath = relativeDirectory ? `${relativeDirectory}/${name}` : name;
      const stat = fs.lstatSync(absolutePath);
      if (stat.isDirectory() && !stat.isSymbolicLink()) visit(absolutePath, relativePath);
      else files.push(relativePath);
    }
  }
  visit(absoluteRoot, '');
  return files;
}

function extractMcpMessageTypes(typesSource) {
  const start = typesSource.indexOf('export type MCPMessageType =');
  const end = typesSource.indexOf('\n\n// Messages FROM extension TO MCP server', start);
  if (start < 0 || end < 0) return [];
  return Array.from(typesSource.slice(start, end).matchAll(/^\s*\|\s*'([^']+)'/gm), (match) => match[1]);
}

function extractRuntimeVersion(versionSource) {
  const match = versionSource.match(/FSB_MCP_VERSION = '([^']+)'/);
  return match ? match[1] : null;
}

function collectExplicitVersions(text) {
  const matches = [];
  const patterns = [
    /fsb-mcp-server@(\d+\.\d+\.\d+)/g,
    /FSB MCP Server (\d+\.\d+\.\d+)/g,
  ];

  for (const pattern of patterns) {
    let match = pattern.exec(text);
    while (match) {
      matches.push(match[1]);
      match = pattern.exec(text);
    }
  }

  return matches;
}

// Minimal README shapes for the outcome-aware tool-count rule (Phase 71 D-27).
// Ten groups sum to 72; the Settings group makes 73.
function syntheticToolCountDocs({
  count,
  marker,
  release = '0.12.0',
  linkCount = count,
  settingsCounted = true,
  rootRowDelta = 0,
  settingsMentionedIn = null,
}) {
  const groups = [
    ['Visual sessions', 2, 'start_visual_session'],
    ['Autopilot and agent navigation', 4, 'run_task'],
    ['Trigger watchers', 4, 'trigger'],
    ['Manual control', 37, 'click'],
    ['Read-only inspection', 8, 'read_page'],
    ['Developer / UAT', 1, 'capture_screenshot'],
    ['Capabilities', 2, 'search_capabilities'],
    ['Observability and replay', 7, 'list_sessions'],
    ['Vault', 4, 'list_credentials'],
    ['Task lifecycle', 3, 'complete_task'],
  ];
  if (settingsCounted) groups.push(['Settings', 1, 'settings']);
  const rootRows = groups.map(([name, k, example], index) => {
    const shown = index === 0 ? k + rootRowDelta : k;
    const extra = settingsMentionedIn === 'root' && index === 8 ? ', `settings`' : '';
    return `| ${name} | ${shown} | \`${example}\`${extra} |`;
  });
  const mcpSections = groups.map(([name, k, example], index) => {
    const extra = settingsMentionedIn === 'mcp' && index === 8 ? '\nThe `settings` tool also lives here.\n' : '';
    return `### ${name} (${k})\n\n| Tool | Purpose |\n|------|---------|\n| \`${example}\` | Example. |\n${extra}`;
  });
  const markers = TOOL_COUNT_MARKERS(release);
  const markerLines = {
    includes: [markers.includes],
    excludes: [markers.excludes],
    none: [],
    both: [markers.includes, markers.excludes],
  }[marker];
  const rootReadme = [
    '# FSB',
    '',
    `- Uses ${count} registered MCP tools for external clients.`,
    '',
    '| Surface | Count | Examples |',
    '|---------|-------|----------|',
    ...rootRows,
    '',
    'Read-only tools bypass the queue.',
    '',
  ].join('\n');
  const mcpReadme = [
    '# FSB MCP Server',
    '',
    `[Quick Start](#quick-start) - [Tools](#tools-${linkCount}-total)`,
    '',
    `## Tools (${count} Total)`,
    '',
    ...mcpSections,
    '### Tool Count Contract',
    '',
    'The documented count is the registered tools/list length.',
    '',
    ...markerLines.flatMap((line) => [line, '']),
    '---',
    '',
    '## Architecture',
    '',
  ].join('\n');
  return { rootReadme, mcpReadme };
}

function runCommand(command, env) {
  return execSync(command, {
    cwd: repoRoot,
    encoding: 'utf8',
    ...(env ? { env } : {}),
  });
}

// Runs a command with a throwaway home directory, so a CLI command that
// writes per-user state never touches this machine's own ~/.fsb or client
// configs.
function runCommandInTemporaryHome(command) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'fsb-version-parity-'));
  try {
    return runCommand(command, {
      ...process.env,
      HOME: home,
      USERPROFILE: home,
      APPDATA: path.join(home, 'AppData', 'Roaming'),
      LOCALAPPDATA: path.join(home, 'AppData', 'Local'),
    });
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
}

async function run() {
  const { compatFor } = await import(pathToFileURL(path.join(repoRoot, 'scripts/lib/mcp-extension-compat.mjs')).href);
  const rootPackageJson = readJson('package.json');
  const packageJson = readJson('mcp/package.json');
  const packageLock = readJson('mcp/package-lock.json');
  const serverJson = readJson('mcp/server.json');
  const versionSource = readText('mcp/src/version.ts');
  const packageReadme = readText('mcp/README.md');
  const packageChangelog = readText('mcp/CHANGELOG.md');
  const publishWorkflow = readText('.github/workflows/npm-publish.yml');
  const extensionWorkflow = readText('.github/workflows/chrome-extension.yml');
  const rootReadme = readText('README.md');
  const typesSource = readText('mcp/src/types.ts');
  const dispatcherSource = readText('extension/ws/mcp-tool-dispatcher.js');
  const manifest = readJson('extension/manifest.json');
  const extensionVersion = manifest.version;
  const canonicalVersion = packageJson.version;
  const backgroundSource = readText('extension/background.js');
  const bridgeSource = readText('extension/ws/mcp-bridge-client.js');
  const delegationUiSpec = readText('.planning/milestones/v0.9.91-phases/61-delegation-ux-sw-eviction-persistence/61-UI-SPEC.md');
  const extProtocolSource = readText('mcp/src/ext-protocol.ts');
  const adapterSource = readText('mcp/src/agent-providers/adapter.ts');
  const adapterRegistrySource = readText('mcp/src/agent-providers/registry.ts');
  const diagnosticsSource = readText('mcp/src/diagnostics.ts');
  const indexSource = readText('mcp/src/index.ts');
  const compatibilitySource = readText('mcp/src/agent-providers/compatibility.ts');
  const nativeConstantsSource = readText('mcp/src/native-host/constants.ts');
  const builtNativeConstantsSource = readText('mcp/build/native-host/constants.js');
  const nativeDaemonSource = readText('mcp/src/native-host/daemon.ts');
  const mcpLock = readJson('mcp/package-lock.json');
  const runtimeIntegrity = readJson('mcp/native-host/runtime-integrity.json');
  const ciSource = readText('.github/workflows/ci.yml');
  const packagingTestSource = readText('tests/mcp-native-host-packaging.test.js');
  const nativeBoundarySource = readText('scripts/verify-native-host-boundary.mjs');
  const buildPreserverSource = readText('scripts/run-mcp-build-preserving-workspace.mjs');
  const focusedRunnerSource = readText('scripts/run-phase63-focused-tests.mjs');
  const rootChangelog = readText('CHANGELOG.md');
  const llmsSource = readText('showcase/angular/scripts/llms.source.md');
  const llmsFullSource = readText('showcase/angular/scripts/llms-full.source.md');
  const llmsPublic = readText('showcase/angular/public/llms.txt');
  const llmsFullPublic = readText('showcase/angular/public/llms-full.txt');
  const promptSource = readText('mcp/src/prompts/index.ts');
  const liveToolCountSources = [
    ['root README', rootReadme],
    ['MCP README', packageReadme],
    ['extension onboarding', readText('extension/ui/onboarding.js')],
    ['showcase home page', readText('showcase/angular/src/app/pages/home/home-page.component.html')],
    ['showcase about page', readText('showcase/angular/src/app/pages/about/about-page.component.html')],
    ['showcase about metadata', readText('showcase/angular/src/app/pages/about/about-page.component.ts')],
    ['showcase agents page', readText('showcase/angular/src/app/pages/agents/agents-page.component.html')],
    ['showcase agents metadata', readText('showcase/angular/src/app/pages/agents/agents-page.component.ts')],
    ['showcase support page', readText('showcase/angular/src/app/pages/support/support-page.component.html')],
    ['showcase support metadata', readText('showcase/angular/src/app/pages/support/support-page.component.ts')],
    ['LLM summary source', llmsSource],
    ['LLM full source', llmsFullSource],
    ['generated LLM summary', llmsPublic],
    ['generated LLM full text', llmsFullPublic],
    ...['messages.xlf', 'messages.de.xlf', 'messages.es.xlf', 'messages.ru.xlf', 'messages.ja.xlf', 'messages.ko.xlf', 'messages.zh-CN.xlf', 'messages.zh-TW.xlf']
      .map((file) => [`showcase locale ${file}`, readText(`showcase/angular/src/locale/${file}`)]),
  ];

  console.log('\n--- metadata parity ---');
  assertEqual(rootPackageJson.version, extensionVersion, 'root package version matches the canonical extension manifest');
  assertEqual(packageLock.version, canonicalVersion, 'mcp/package-lock.json top-level version matches canonical package version');
  assertEqual(packageLock.packages[''].version, canonicalVersion, 'mcp/package-lock.json root package version matches canonical package version');
  assertEqual(extractRuntimeVersion(versionSource), canonicalVersion, 'FSB_MCP_VERSION matches canonical package version');
  assertEqual(serverJson.version, canonicalVersion, 'server.json top-level version matches canonical package version');
  assertEqual(serverJson.packages[0].version, canonicalVersion, 'server.json package version matches canonical package version');

  console.log('\n--- release documentation parity ---');
  for (const { ok, msg } of releaseDocParityChecks({
    rootChangelog,
    packageReadme,
    packageChangelog,
    extensionVersion,
    mcpVersion: canonicalVersion,
    compatMinimum: compatFor(canonicalVersion).minimum,
  })) {
    assert(ok, msg);
  }
  assert(publishWorkflow.includes("- 'mcp-v*'"), 'MCP release workflow supports MCP tags');
  assert(publishWorkflow.includes('test "$GITHUB_REF_NAME" = "mcp-v${{ steps.package-version.outputs.version }}"'), 'MCP workflow binds the tag to mcp/package.json');
  assert(publishWorkflow.includes('git merge-base --is-ancestor "$release_commit" origin/main'), 'release workflow requires the tagged commit to be on main');
  assert(publishWorkflow.includes('--access public --tag latest'), 'MCP release workflow moves npm latest to the MCP version');
  assert(!publishWorkflow.includes("- 'extension-v*'") && !/^\s+- 'v\*'$/mu.test(publishWorkflow), 'MCP workflow has no extension or shared tag trigger');
  assert(extensionWorkflow.includes("- 'extension-v*'"), 'extension workflow owns the extension release tag');
  assert(extensionWorkflow.includes('test "$GITHUB_REF_NAME" = "extension-v${{ steps.extension-version.outputs.version }}"'), 'extension workflow binds its tag to extension/manifest.json');
  assert(!extensionWorkflow.includes("- 'mcp-v*'") && !/^\s+- 'v\*'$/mu.test(extensionWorkflow), 'extension workflow has no MCP or shared tag trigger');
  for (const [name, content] of [
    ['LLM summary source', llmsSource],
    ['LLM full source', llmsFullSource],
    ['generated LLM summary', llmsPublic],
    ['generated LLM full text', llmsFullPublic],
  ]) {
    assert(content.includes(`fsb-mcp-server ${canonicalVersion}`), `${name} advertises the canonical MCP release`);
  }
  console.log('\n--- published tool counts match the built server ---');
  // Phase 71 D-27: the documented count follows the Tool Count Contract marker
  // in mcp/README.md against the built tools/list length, never a literal.
  const { listCurrentTools } = await import(pathToFileURL(path.join(repoRoot, 'tests/helpers/mcp-in-process.mjs')).href);
  const builtToolNames = (await listCurrentTools()).map((tool) => tool.name);
  for (const retired of ['start_visual_session', 'end_visual_session', 'back']) {
    assert(!builtToolNames.includes(retired), `retired ${retired} tool stays off the MCP surface`);
  }
  const releaseDelta = JSON.parse(readText('tests/fixtures/mcp-release-delta-0.95.0.json'));
  const toolCount = checkToolCountDocs({
    rootReadme,
    mcpReadme: packageReadme,
    builtToolNames,
    manifest: releaseDelta,
    mcpVersion: canonicalVersion,
  });
  assert(toolCount.ok,
    `README tool counts follow the Tool Count Contract against the built tools/list (state: ${toolCount.state}, expected: ${toolCount.expected}, built: ${builtToolNames.length}, errors: ${toolCount.errors.join('; ') || 'none'})`);
  // Every other published count states the count the contract expects: the
  // built length, or that length minus the unpublished release's added tools.
  const expectedToolCount = typeof toolCount.expected === 'number' ? toolCount.expected : builtToolNames.length;

  // Counts that were published or planned before and are now wrong: 66 and 68
  // never matched the server, 69 is the 0.11.5 surface and 72/73 the counts
  // before 0.11.5 removed three tools. The count the contract expects is
  // never banned. Release notes in the catalogs are history and stay out.
  const staleCounts = [66, 68, 69, 72, 73].filter((count) => count !== expectedToolCount).join('|');
  const staleClaim = new RegExp(`\\b(?:${staleCounts})(?:-tool| MCP| granular| registered| tools| Tools| available)|\\b(?:${staleCounts}) <(?:span|x)\\b[^>]*>MCP|\\((?:${staleCounts}) tools\\)|Tools \\((?:${staleCounts}) Total\\)`, 'u');
  const withoutReleaseNotes = (text) => text.replace(/<trans-unit id="releaseNotes\.[^"]*"[\s\S]*?<\/trans-unit>/gu, '');
  const withoutReleaseHistory = (text) => text.replace(/^- \[Release notes\]\([^)\n]*\):[^\n]*$/gmu, '');
  for (const [name, content] of liveToolCountSources) {
    assert(!staleClaim.test(name.startsWith('showcase locale ') ? withoutReleaseNotes(content) : withoutReleaseHistory(content)),
      `${name} contains no stale ${staleCounts.replace(/\|/gu, '/')}-tool surface claim`);
  }

  // A count claim is "N-tool", "N [registered|granular] [MCP [browser]] tools",
  // or a "Tools ... N available" row. Markup is stripped first, so
  // "68 <span>MCP</span> tools" reads as "68 MCP tools". "53 browser tools" and
  // "4 trigger tools" count the extension's own registry, not MCP, and stay out.
  const TOOL_COUNT_CLAIM = /(?<![\w.])(\d+)(?:-tool\b|\s+(?:(?:registered|granular)\s+)?(?:MCP\s+(?:browser\s+)?)?tools\b)|\btools?\b[^\d\n]{0,12}?(?<![\w.])(\d+)\s+available\b/giu;
  const withoutMarkup = (text) => text
    .replace(/<x\b[^>]*\/>/gu, '')
    .replace(/<[^>]+>/gu, ' ')
    .replace(/\s+/gu, ' ');
  const claimedCounts = (text) => Array.from(withoutMarkup(text).matchAll(TOOL_COUNT_CLAIM),
    (match) => Number(match[1] ?? match[2]));
  const statesToolCount = new RegExp(`(?<![\\d.])${expectedToolCount}(?![\\d.])`, 'u');
  // The READMEs follow the Tool Count Contract above. Onboarding names no
  // tool count (71-10), so a withheld MCP release cannot force an extension
  // edit. The other two are scanned for stale claims only.
  const contractSources = new Set(['root README', 'MCP README']);
  const sourcesWithoutClaims = new Set(['extension onboarding', 'showcase about metadata', 'showcase support page']);
  for (const [name, content] of liveToolCountSources) {
    if (contractSources.has(name)) continue;
    if (!name.startsWith('showcase locale ')) {
      const counts = claimedCounts(withoutReleaseHistory(content));
      assert(counts.length > 0 || sourcesWithoutClaims.has(name),
        `${name} still states a tool count the check can read`);
      assert(counts.every((count) => count === expectedToolCount),
        `${name} states the ${expectedToolCount}-tool registered surface (claims found: ${counts.join(', ') || 'none'})`);
      continue;
    }
    // Catalogs: every unit whose English source states a count must state the
    // live count, and so must its translation. Release notes are history.
    for (const unit of content.matchAll(/<trans-unit id="([^"]+)"[\s\S]*?<\/trans-unit>/gu)) {
      if (unit[1].startsWith('releaseNotes.')) continue;
      const source = (unit[0].match(/<source>([\s\S]*?)<\/source>/u) || [])[1] || '';
      const counts = claimedCounts(source);
      if (counts.length === 0) continue;
      assert(counts.every((count) => count === expectedToolCount),
        `${name} ${unit[1]} source states ${expectedToolCount} tools (got ${counts.join(', ')})`);
      const target = (unit[0].match(/<target[^>]*>([\s\S]*?)<\/target>/u) || [])[1];
      if (target !== undefined) {
        assert(statesToolCount.test(withoutMarkup(target)), `${name} ${unit[1]} translation states ${expectedToolCount} tools`);
      }
    }
  }
  assert(claimedCounts(readText('extension/ui/onboarding.js')).length === 0,
    'extension onboarding names no MCP tool count (71-10)');
  assert(promptSource.includes('FSB Tool Reference (49 tools)') &&
    promptSource.includes('## Developer / UAT (1 tool)') &&
    promptSource.includes('## Observability (7 tools)') &&
    promptSource.includes('| get_session_replay |') &&
    promptSource.includes('| replay_session |'),
  'shipped tool-reference prompt advertises its 49 listed tools, screenshot capture, and both replay observability tools');

  console.log('\n--- tool count rule, both doc states ---');
  {
    const markers = TOOL_COUNT_MARKERS('0.12.0');
    assertEqual(markers.includes, 'The documented count includes the tools added in fsb-mcp-server 0.12.0.',
      'includes marker sentence is exact');
    assertEqual(markers.excludes,
      'The documented count excludes the tools added in fsb-mcp-server 0.12.0, which is not published yet.',
      'excludes marker sentence is exact');
    assertEqual(collectExplicitVersions(`${markers.includes}\n${markers.excludes}`).length, 0,
      'marker sentences name the release without an explicit fsb-mcp-server@ version');
    const syntheticBuilt = [...Array.from({ length: 72 }, (_, index) => `tool_${index}`), 'settings'];
    const syntheticCase = (name, docsOptions, mcpVersion, expectation) => {
      const docs = syntheticToolCountDocs(docsOptions);
      const result = checkToolCountDocs({ ...docs, builtToolNames: syntheticBuilt, manifest: { release: '0.12.0', addedTools: ['settings'] }, mcpVersion });
      if (expectation.ok) {
        assert(result.ok && result.state === expectation.state && result.expected === expectation.expected,
          `${name} (state: ${result.state}, expected: ${result.expected}, errors: ${result.errors.join('; ') || 'none'})`);
      } else {
        assert(!result.ok && result.errors.some((error) => error.startsWith(expectation.rule)),
          `${name} (errors: ${result.errors.join('; ') || 'none'})`);
      }
    };
    syntheticCase('includes with 73 documented, 73 built at 0.11.2 passes',
      { count: 73, marker: 'includes' }, '0.11.2', { ok: true, state: 'includes', expected: 73 });
    syntheticCase('includes with 73 documented, 73 built at 0.12.0 passes',
      { count: 73, marker: 'includes' }, '0.12.0', { ok: true, state: 'includes', expected: 73 });
    syntheticCase('excludes with 72 documented and no settings row, 73 built at 0.11.2 passes (the M-71-11b state)',
      { count: 72, marker: 'excludes', settingsCounted: false }, '0.11.2', { ok: true, state: 'excludes', expected: 72 });
    syntheticCase('excludes with 72 documented at 0.12.0 is refused',
      { count: 72, marker: 'excludes', settingsCounted: false }, '0.12.0', { ok: false, rule: 'excludes_after_release' });
    syntheticCase('excludes with 72 documented at 0.12.1 is refused',
      { count: 72, marker: 'excludes', settingsCounted: false }, '0.12.1', { ok: false, rule: 'excludes_after_release' });
    syntheticCase('includes with 72 documented is refused',
      { count: 72, marker: 'includes', settingsCounted: false }, '0.11.2', { ok: false, rule: 'mcp_tools_heading' });
    syntheticCase('excludes with 72 documented that still lists settings in a counted root row is refused',
      { count: 72, marker: 'excludes', settingsCounted: false, settingsMentionedIn: 'root' }, '0.11.2',
      { ok: false, rule: 'excluded_tool_counted' });
    syntheticCase('excludes with 72 documented that still lists settings under a counted MCP heading is refused',
      { count: 72, marker: 'excludes', settingsCounted: false, settingsMentionedIn: 'mcp' }, '0.11.2',
      { ok: false, rule: 'excluded_tool_counted' });
    syntheticCase('no marker sentence is refused',
      { count: 73, marker: 'none' }, '0.11.2', { ok: false, rule: 'marker_missing' });
    syntheticCase('both marker sentences are refused',
      { count: 73, marker: 'both' }, '0.11.2', { ok: false, rule: 'marker_ambiguous' });
    syntheticCase('a root table summing to 72 under "73 registered MCP tools" is refused',
      { count: 73, marker: 'includes', rootRowDelta: -1 }, '0.11.2', { ok: false, rule: 'root_table_sum' });
    syntheticCase('a "## Tools (73 Total)" heading whose contents link targets #tools-69-total is refused',
      { count: 73, marker: 'includes', linkCount: 69 }, '0.11.2', { ok: false, rule: 'contents_link' });
  }

  console.log('\n--- cli output parity ---');
  const helpOutput = runCommand('node mcp/build/index.js help');
  // A bare install also sets up FSB's local helper (native messaging host).
  // Its dry run prints the same banner and usage and changes nothing.
  const installOutput = runCommandInTemporaryHome('node mcp/build/index.js install --dry-run');
  assert(helpOutput.includes(`FSB MCP Server ${canonicalVersion}`), 'help output prints canonical MCP version');
  assert(installOutput.includes(`FSB MCP Server ${canonicalVersion}`), 'install output prints canonical MCP version');

  console.log('\n--- docs flow parity ---');
  assert(packageReadme.includes('doctor'), 'mcp README mentions doctor');
  assert(packageReadme.includes('status --watch'), 'mcp README mentions status --watch');
  assert(rootReadme.includes('doctor'), 'root README mentions doctor');
  assert(rootReadme.includes('status --watch'), 'root README mentions status --watch');

  const explicitVersions = [
    ...collectExplicitVersions(packageReadme),
    ...collectExplicitVersions(rootReadme),
  ];
  for (const version of explicitVersions) {
    assertEqual(version, canonicalVersion, `explicit README MCP version reference stays on ${canonicalVersion}`);
  }

  console.log('\n--- Phase 57 additive wire freeze ---');
  const messageTypes = extractMcpMessageTypes(typesSource);
  const mergedAdditiveMessageTypes = [
    'mcp:task-status',
    'mcp:capture-screenshot',
    'mcp:get-session-replay',
    'mcp:replay-session',
    'system:client-inventory',
    'mcp:get-settings',
    'mcp:set-setting',
  ];
  const historicalMessageTypes = messageTypes.filter(
    (type) => !mergedAdditiveMessageTypes.includes(type),
  );
  assert(
    JSON.stringify(historicalMessageTypes) === JSON.stringify(prePhase57MessageTypes),
    'every pre-Phase-57 MCPMessageType remains present, unchanged, and in order',
  );
  assert(
    JSON.stringify(messageTypes.filter((type) => mergedAdditiveMessageTypes.includes(type)))
      === JSON.stringify(mergedAdditiveMessageTypes),
    'the merged branch retains the reviewed task-status, replay, client-inventory and Phase 66.1 settings additive MCPMessageType values, in order',
  );
  assert(
    /type: 'mcp:result' \| 'mcp:progress' \| 'mcp:error';/.test(typesSource),
    'the MCP response type union remains byte-stable',
  );
  assertEqual(
    sha256('extension/ai/tool-definitions.js'),
    sha256('mcp/ai/tool-definitions.cjs'),
    'extension and server MCP tool definitions remain byte-identical after the Sheets additions',
  );
  assert(
    dispatcherSource.includes('return { success: true, agentId, agentIdShort, ownershipTokens: seededOwnershipTokens, connectionId: connectionId };'),
    'agent:register response remains the exact established envelope',
  );

  console.log('\n--- Phase 59 wire and Phase 60 adapter freeze ---');
  assert(
    messageTypes.every((type) => !type.startsWith('ext:')),
    'the Phase 59 ext frame family remains outside the historical MCPMessageType union',
  );
  for (const shape of [
    "type: 'ext:request';",
    "type: 'ext:event';",
    "type: 'ext:response'; payload: Record<string, unknown>; error?: never",
    "type: 'ext:response'; error: ExtError; payload?: never",
    "export type BridgeCapability = 'agent-spawn';",
    'capabilities?: BridgeCapability[];',
  ]) {
    assert(typesSource.includes(shape), `Phase 59 additive wire shape remains exact: ${shape}`);
  }
  const extErrorBlock = extProtocolSource.match(/EXT_ERROR_CODES = Object\.freeze\(\[([\s\S]*?)\]\s*as const\)/);
  const actualExtErrorCodes = extErrorBlock
    ? Array.from(extErrorBlock[1].matchAll(/'([^']+)'/g), (match) => match[1])
    : [];
  assert(
    JSON.stringify(actualExtErrorCodes) === JSON.stringify(phase59ExtErrorCodes),
    'Phase 59 transport errors remain the exact five-value ordered set',
  );
  assert(
    /const REQUEST_KEYS = new Set\(\['id', 'type', 'method', 'payload'\]\);/.test(extProtocolSource)
      && /const EVENT_KEYS = new Set\(\['id', 'type', 'event', 'payload'\]\);/.test(extProtocolSource)
      && /const RESPONSE_KEYS = new Set\(\['id', 'type', 'payload', 'error'\]\);/.test(extProtocolSource)
      && /if \(hasPayload === hasError\) return null;/.test(extProtocolSource),
    'Phase 59 request/event/response parsers remain closed and response payload/error stays exclusive',
  );

  const adapterInterface = adapterSource.match(/export interface AgentProviderAdapter\s*\{([\s\S]*?)\n\}/);
  const actualAdapterMethods = adapterInterface
    ? Array.from(adapterInterface[1].matchAll(/^\s*([A-Za-z][A-Za-z0-9]*)\(/gm), (match) => match[1])
    : [];
  assert(
    JSON.stringify(actualAdapterMethods) === JSON.stringify(phase60AdapterMethods),
    'Phase 60 provider-neutral adapter remains exactly five methods in order',
  );
  assert(
    /export interface AgentEvent\s*\{\s*readonly type: AgentEventType;\s*readonly sessionId: string;\s*readonly payload: Readonly<Record<string, unknown>>;\s*\}/m.test(adapterSource),
    'Phase 60 adapter still exposes only normalized type/sessionId/payload events',
  );
  const productionRegistryBlock = adapterRegistrySource.match(
    /export function createProductionAdapterRegistry\([\s\S]*?\n\}/,
  );
  const productionRegistryIds = productionRegistryBlock
    ? Array.from(productionRegistryBlock[0].matchAll(/^\s*id: ([A-Z_]+_ADAPTER_ID),$/gm), (match) => match[1])
    : [];
  assert(
    /const CANONICAL_IDS = Object\.freeze\(\[\s*CLAUDE_CODE_ADAPTER_ID,\s*GROK_BUILD_ADAPTER_ID,\s*\] as const\);/m.test(adapterRegistrySource)
      && JSON.stringify(productionRegistryIds) === JSON.stringify([
        'CLAUDE_CODE_ADAPTER_ID',
        'GROK_BUILD_ADAPTER_ID',
      ])
      && /adapter: createClaudeCodeAdapter\(dependencies\)/m.test(productionRegistryBlock?.[0] || '')
      && /adapter: createGrokBuildAdapter\(\{[\s\S]*?kill: dependencies\.kill,[\s\S]*?\}\)/m.test(productionRegistryBlock?.[0] || '')
      && !/CODEX_ADAPTER_ID|createCodexAdapter|from '\.\/codex\.js'/.test(adapterRegistrySource)
      && !/OPENCODE_ADAPTER_ID|createOpenCodeAdapter|from '\.\/opencode\.js'/.test(adapterRegistrySource)
      && /from '\.\/grok\.js'/.test(adapterRegistrySource),
    'production registry is the exact closed Claude Code/Grok Build roster',
  );
  assert(
    !/(?:hold|resume|status)\s*\(/.test(adapterInterface ? adapterInterface[1] : ''),
    'Phase 61 lifecycle does not expand the frozen Phase 60 adapter interface',
  );

  console.log('\n--- Phase 62 doctor compatibility authority ---');
  const runDoctorBlock = indexSource.match(
    /async function runDoctor\([\s\S]*?\n\}\n\nasync function runWaitForExtension/,
  );
  const runDoctorSource = runDoctorBlock ? runDoctorBlock[0] : '';
  assertEqual(
    (runDoctorSource.match(/collectBridgeDiagnostics\(/g) || []).length,
    1,
    'doctor collects exactly one diagnostics snapshot',
  );
  assert(
    runDoctorSource.includes('JSON.stringify(diagnostics, null, 2)')
      && runDoctorSource.includes('formatDoctor(diagnostics)'),
    'doctor text and JSON modes consume the same collected snapshot',
  );
  assert(
    runDoctorSource.includes("diagnostics.diagnosticLayer === 'healthy' ? 0 : 1"),
    'doctor preserves its established healthy/unhealthy exit semantics',
  );
  assert(
    diagnosticsSource.includes('ADAPTER_COMPATIBILITY_MATRIX')
      && diagnosticsSource.includes('classifyAdapterCompatibility')
      && diagnosticsSource.includes('compatibilityMatrix: ADAPTER_COMPATIBILITY_MATRIX'),
    'doctor collection imports and returns the canonical compatibility authority',
  );
  assert(
    !indexSource.includes('classifyAdapterCompatibility')
      && !indexSource.includes('ADAPTER_COMPATIBILITY_MATRIX')
      && !indexSource.includes("'2.1.177'"),
    'doctor formatter neither reclassifies nor hardcodes canonical adapter versions',
  );
  assert(
    compatibilitySource.includes("profileVersion: '2.1.177'")
      && compatibilitySource.includes("minimumVersion: '2.1.177'")
      && compatibilitySource.includes("testedThroughVersion: '2.1.177'"),
    'canonical matrix remains the sole explicit Phase 62 version/profile authority',
  );

  const doctorCollectorBlock = diagnosticsSource.match(
    /async function collectAdapterDoctorRows[\s\S]*?\n\}\n\nfunction projectBridgeAuthMetadata/,
  );
  const doctorCollectorSource = doctorCollectorBlock ? doctorCollectorBlock[0] : '';
  assert(
    doctorCollectorBlock !== null
      && !/process\.env|providerConfig|sessionSecret\s*:|\.connect\s*\(|\.start\s*\(|browser|chrome\./.test(doctorCollectorSource),
    'adapter doctor collection has no auth inference, provider start, or browser authority',
  );
  const authProjectionBlock = diagnosticsSource.match(
    /function projectBridgeAuthMetadata[\s\S]*?\n\}\n\nfunction emptyActiveTab/,
  );
  const authProjectionSource = authProjectionBlock ? authProjectionBlock[0] : '';
  assert(
    authProjectionBlock !== null
      && !/\.\.\.|sessionId|allowedExtensionOrigin|previousSecret|fingerprint|bearer|token/i.test(authProjectionSource),
    'bridge-auth doctor projection neither spreads nor names forbidden private fields',
  );

  console.log('\n--- Phase 63 native doctor projection boundary ---');
  const formatDoctorBlock = indexSource.match(
    /export function formatDoctor[\s\S]*?\n\}\n\nfunction buildCursorDeeplink/,
  );
  const formatDoctorSource = formatDoctorBlock ? formatDoctorBlock[0] : '';
  assert(
    formatDoctorBlock !== null
      && formatDoctorSource.indexOf("lines.push('Bridge auth:');")
        < formatDoctorSource.indexOf("lines.push('Native messaging host:');")
      && formatDoctorSource.indexOf("lines.push('Native messaging host:');")
        < formatDoctorSource.indexOf("lines.push('Install paths:');"),
    'doctor source pins Native messaging host after Bridge auth and before Install paths',
  );
  for (const label of [
    'Install state',
    'Expected location',
    'Manifest/registry',
    'Extension allowlist',
    'Launcher',
    'Daemon',
    'Reason',
  ]) {
    assert(
      formatDoctorSource.includes(`lines.push(\`  ${label}:`),
      `doctor formatter retains the approved native label: ${label}`,
    );
  }

  const nativeProjectorBlock = diagnosticsSource.match(
    /export function projectNativeHostBrowserStatus[\s\S]*?\n\}\n\nfunction readOwnCallable/,
  );
  const nativeProjectorSource = nativeProjectorBlock ? nativeProjectorBlock[0] : '';
  assert(
    nativeProjectorBlock !== null
      && nativeProjectorSource.includes(
        'return Object.freeze({ installState, registration, allowlist, launcher, daemon });',
      ),
    'browser-safe native projector explicitly reconstructs the exact five approved keys',
  );
  assert(
    !/expectedLocation|reason|registry|path|manifest|error|username|environment|secret|session|child|task|\.\.\./i
      .test(nativeProjectorSource),
    'browser-safe native projector cannot name or spread local, registry, or private detail',
  );
  assert(
    runDoctorSource.includes('JSON.stringify(diagnostics, null, 2)')
      && runDoctorSource.includes('formatDoctor(diagnostics)')
      && !/installNativeHost|uninstallNativeHost|wakeNativeHost|repairNativeHost|rotateBridgeSessionSecret|resetBridgePairing|startServeDelegation/.test(runDoctorSource),
    'the one doctor route projects one snapshot without native mutation, wake, pairing, or serve authority',
  );

  const nativeCollectionIndex = diagnosticsSource.indexOf(
    'const nativeHost = await collectNativeHostDoctor(inspectNativeHost);',
  );
  const bridgeCreationIndex = diagnosticsSource.indexOf('const bridge = bridgeFactory();');
  assert(
    nativeCollectionIndex >= 0
      && bridgeCreationIndex >= 0
      && nativeCollectionIndex < bridgeCreationIndex,
    'native diagnostics are collected once before bridge probes',
  );
  assertEqual(
    (diagnosticsSource.match(/const nativeHost = await collectNativeHostDoctor\(inspectNativeHost\);/g) || []).length,
    1,
    'the diagnostics collector has one native inspection collection site',
  );
  const doctorLayerBlock = diagnosticsSource.match(
    /export function classifyDoctorLayer[\s\S]*?\n\}\n\nexport function applyDiagnosticClassification/,
  );
  assert(
    doctorLayerBlock !== null && !doctorLayerBlock[0].includes('nativeHost'),
    'optional native-host state cannot change historical doctor-layer classification',
  );

  console.log('\n--- Phase 61 Chrome 116 and Phase 63 native permission boundary ---');
  assertEqual(manifest.manifest_version, 3, 'extension remains on Manifest V3');
  assertEqual(manifest.minimum_chrome_version, '116', 'extension minimum Chrome version is exactly string 116');
  assertEqual(rootPackageJson.engines.chrome, '>=116.0.0', 'root engine metadata requires Chrome 116');
  assertEqual(rootPackageJson.config.min_chrome_version, '116.0.0', 'root setup metadata requires Chrome 116');
  assert(rootReadme.includes('Chromium 116+'), 'root prerequisites document the Chromium 116 browser floor');
  assert(packageReadme.includes('Chromium 116+'), 'MCP prerequisites document the Chromium 116 browser floor');
  assert(!rootReadme.includes('Chrome 88+'), 'root prerequisites do not advertise the obsolete Chrome 88 floor');
  for (const browser of ['chrome', 'edge', 'brave', 'chromium']) {
    assert(
      packageReadme.includes(`--browser ${browser}`),
      `MCP native-host help documents the ${browser} browser selector`,
    );
  }
  assert(
    packageReadme.includes('Extension IDs are browser-installation-specific'),
    'MCP native-host help documents browser-specific extension IDs',
  );
  assertEqual(
    String(Number.parseInt(rootPackageJson.engines.chrome.replace(/^>=/, ''), 10)),
    manifest.minimum_chrome_version,
    'engine metadata normalizes to the manifest Chrome floor',
  );
  assertEqual(
    String(Number.parseInt(rootPackageJson.config.min_chrome_version, 10)),
    manifest.minimum_chrome_version,
    'setup metadata normalizes to the manifest Chrome floor',
  );
  assert(
    JSON.stringify(manifest.permissions) === JSON.stringify(phase63ExtensionPermissions),
    'merged permission roster retains nativeMessaging and Skopeo notifications',
  );
  assert(
    JSON.stringify(manifest.host_permissions) === JSON.stringify(['<all_urls>']),
    'Chrome 116 pin adds no host permission',
  );
  assert(
    JSON.stringify(manifest.background) === JSON.stringify({ service_worker: 'background.js' }),
    'background service-worker declaration remains unchanged',
  );
  // The vault's Argon2 runs as WebAssembly, which Chromium's default MV3
  // policy ("script-src 'self';") blocks. 'wasm-unsafe-eval' allows only
  // WebAssembly compilation; eval and remote code stay blocked.
  assert(
    JSON.stringify(manifest.content_security_policy)
      === JSON.stringify({ extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self';" }),
    'extension-page CSP adds only WebAssembly to the MV3 default',
  );
  assert(
    !/'unsafe-eval'|'unsafe-inline'/.test(JSON.stringify(manifest.content_security_policy))
      && !Object.prototype.hasOwnProperty.call(manifest, 'sandbox'),
    "extension CSP allows neither 'unsafe-eval' nor 'unsafe-inline', and declares no sandbox pages",
  );
  assert(
    JSON.stringify(manifest.content_scripts) === JSON.stringify(prePhase61ContentScripts),
    'content-script declarations remain unchanged',
  );
  assertEqual(
    manifest.permissions.filter((permission) => permission === 'nativeMessaging').length,
    1,
    'nativeMessaging permission appears exactly once',
  );
  assert(!manifest.permissions.includes('downloads'), 'downloads permission remains absent');
  for (const manifestKey of ['optional_permissions', 'optional_host_permissions', 'externally_connectable']) {
    assert(!Object.prototype.hasOwnProperty.call(manifest, manifestKey), `${manifestKey} authority remains absent`);
  }

  const bridgeImport = "try { importScripts('ws/mcp-bridge-client.js'); } catch (e) { console.error('[FSB] Failed to load mcp-bridge-client.js:', e.message); }";
  assertEqual(backgroundSource.split(bridgeImport).length - 1, 1, 'background loads the established bridge script exactly once');
  assert(
    backgroundSource.indexOf("importScripts('ws/mcp-tool-dispatcher.js')") < backgroundSource.indexOf(bridgeImport),
    'bridge load order remains after the MCP dispatcher',
  );

  for (const pattern of [
    /chrome\.runtime\.(?:connectNative|sendNativeMessage)\s*\(/,
    /\bnativeMessaging\b/,
    /\bchild_process\b/,
    /\bprocess\s*\./,
    /\b(?:execFile|execSync|spawn|spawnSync|fork)\s*\(/,
    /\brestart(?:Daemon|Service|Process)\s*\(/i,
  ]) {
    assert(!pattern.test(bridgeSource), `extension bridge has no native, shell, process, or daemon-restart authority matching ${pattern}`);
  }

  for (const snippet of [
    'Copy doctor command',
    'Open provider setup',
    'does not offer automatic retry or daemon restart',
    'It cannot edit files, run shell commands, or fetch arbitrary URLs.',
  ]) {
    assert(delegationUiSpec.includes(snippet), `approved future UI contract retains data-only recovery text: ${snippet}`);
  }
  assert(!/doctor|provider setup/i.test(bridgeSource), 'bridge does not implement or execute future doctor/setup UI dispositions');

  console.log('\n--- Phase 63 protocol, package, and artifact parity ---');
  const nativeConstantTokens = [
    "NATIVE_HOST_NAME = 'io.github.fullselfbrowsing.fsb_native_host'",
    "NATIVE_HOST_DEFAULT_EXTENSION_ID = 'badgafnfchcihdfnjneklogedcdkmjfk'",
    'NATIVE_HOST_PROTOCOL_VERSION = 1',
    'NATIVE_HOST_MAX_FRAME_BYTES = 4096',
    "NATIVE_HOST_HEALTH_PRODUCT = 'fsb-mcp-server'",
    "NATIVE_HOST_HEALTH_PROTOCOL = 'fsb-native-host-health-v1'",
    'NATIVE_HOST_SERVICE_PORT = 7226',
    'NATIVE_HOST_OWNER_MARKER_SCHEMA = 1',
  ];
  for (const token of nativeConstantTokens) {
    assert(nativeConstantsSource.includes(token), `source native-host constants retain ${token}`);
    assert(builtNativeConstantsSource.includes(token), `compiled native-host constants retain ${token}`);
  }
  assert(
    nativeDaemonSource.includes('const HEALTH_URL = `http://127.0.0.1:${NATIVE_HOST_SERVICE_PORT}/health`;')
      && nativeDaemonSource.includes('value.service !== NATIVE_HOST_HEALTH_PRODUCT')
      && nativeDaemonSource.includes('value.nativeHostProtocol !== NATIVE_HOST_PROTOCOL_VERSION')
      && nativeDaemonSource.includes("return value.serveReady ? 'ready' : 'not_ready';"),
    'daemon health gate pins loopback endpoint, product, protocol, and explicit readiness',
  );

  assert(
    JSON.stringify(packageJson.dependencies) === JSON.stringify(phase63ExactProductionDependencies),
    'MCP direct production dependencies remain exact-pinned and closed',
  );
  assert(
    JSON.stringify(packageJson.bundleDependencies) === JSON.stringify(phase63BundleDependencies),
    'MCP bundleDependencies retain the exact ordered production roster',
  );
  assert(
    JSON.stringify(mcpLock.packages[''].dependencies) === JSON.stringify(phase63ExactProductionDependencies)
      && JSON.stringify(mcpLock.packages[''].bundleDependencies) === JSON.stringify(phase63BundleDependencies),
    'lock root repeats the exact dependency pins and bundle roster',
  );
  assert(
    runtimeIntegrity.schema === 1
      && runtimeIntegrity.packageName === packageJson.name
      && runtimeIntegrity.packageVersion === packageJson.version
      && runtimeIntegrity.lockSha256 === sha256('mcp/package-lock.json'),
    'runtime integrity receipt binds schema, package identity, version, and exact lock bytes',
  );
  assert(
    JSON.stringify(runtimeIntegrity.directDependencies) === JSON.stringify(
      phase63BundleDependencies.map((name) => ({
        name,
        version: phase63ExactProductionDependencies[name],
      })),
    )
      && JSON.stringify(runtimeIntegrity.bundleDependencies) === JSON.stringify(phase63BundleDependencies)
      && JSON.stringify(runtimeIntegrity.productionPackages) === JSON.stringify(deriveProductionLockRows(mcpLock)),
    'runtime integrity receipt is the exact lock-derived production closure',
  );

  assertEqual(packageJson.files.filter((entry) => entry === 'native-host/').length, 1,
    'MCP package includes the native-host payload root exactly once');
  for (const artifactPath of [
    'mcp/native-host/posix/fsb-native-host-launcher.mjs.in',
    'mcp/native-host/runtime-integrity.json',
    'mcp/native-host/windows/fsb-native-host-bootstrap.c',
    'mcp/native-host/windows/fsb-native-host-bootstrap-version.rc.in',
    'mcp/native-host/windows/fsb-native-host-registry.c',
    'mcp/native-host/windows/fsb-native-host-registry-version.rc.in',
  ]) {
    assert(fs.existsSync(path.join(repoRoot, artifactPath)), `required native package source exists: ${artifactPath}`);
  }
  for (const workflowToken of [
    'native-host-windows:',
    'node scripts/build-native-host-windows.mjs --arch x64',
    'node scripts/build-native-host-windows.mjs --arch arm64',
    'mcp/native-host/bin/win32-x64/fsb-native-host.exe',
    'mcp/native-host/bin/win32-x64/fsb-native-host-registry.exe',
    'mcp/native-host/bin/win32-arm64/fsb-native-host.exe',
    'mcp/native-host/bin/win32-arm64/fsb-native-host-registry.exe',
    'mcp/native-host/windows-artifacts.json',
    'runtime-payload:',
    'node tests/mcp-native-host-packaging.test.js --section workflow-and-pack',
  ]) {
    assert(ciSource.includes(workflowToken), `CI retains blocking native artifact proof: ${workflowToken}`);
  }
  for (const packedArtifactToken of [
    'native-host/bin/win32-x64/fsb-native-host.exe',
    'native-host/bin/win32-x64/fsb-native-host-registry.exe',
    'native-host/bin/win32-arm64/fsb-native-host.exe',
    'native-host/bin/win32-arm64/fsb-native-host-registry.exe',
    'native-host/windows-artifacts.json',
    'native-host/posix/fsb-native-host-launcher.mjs.in',
    'native-host/runtime-integrity.json',
    'build/native-host/index.js',
  ]) {
    assert(packagingTestSource.includes(packedArtifactToken),
      `packed-artifact contract retains ${packedArtifactToken}`);
  }
  const nativePayloadFiles = recursivelyListFiles('mcp/native-host');
  assert(
    nativePayloadFiles.every((relativePath) => !/(?:^|\/)(?:[^/]+\.(?:bat|cmd)|native-host-shim|com\.fsb\.mcp|sea-config)(?:$|\/)/iu.test(relativePath)),
    'native payload tree contains no batch, command, SEA, or historical-shim artifact',
  );
  const nativeSourceGraph = recursivelyListFiles('mcp/src/native-host')
    .map((relativePath) => readText(`mcp/src/native-host/${relativePath}`))
    .join('\n');
  assert(
    !/com\.fsb\.mcp|native-host-shim|mcp-to-ext|ext-to-mcp|ipc[-_ ]relay|echo[-_ ]mode/iu.test(nativeSourceGraph),
    'native source graph contains no historical shim, relay, or echo-mode authority',
  );

  console.log('\n--- Phase 63 fresh source/compiled topology and build lifecycle parity ---');
  const actualNativeSourceFiles = recursivelyListFiles('mcp/src/native-host')
    .filter((relativePath) => relativePath.endsWith('.ts'));
  const actualNativeCompiledFiles = recursivelyListFiles('mcp/build/native-host')
    .filter((relativePath) => relativePath.endsWith('.js'));
  assert(
    JSON.stringify(actualNativeSourceFiles) === JSON.stringify(phase63NativeSourceFiles),
    'source native-host graph is the exact ordered eight-file leaf roster',
  );
  assert(
    JSON.stringify(actualNativeCompiledFiles) === JSON.stringify(phase63NativeCompiledFiles),
    'fresh compiled native-host graph mirrors the exact ordered eight-file leaf roster',
  );
  const actualInstallSourceFiles = recursivelyListFiles('mcp/src/native-host-install')
    .filter((relativePath) => relativePath.endsWith('.ts'));
  const actualInstallCompiledFiles = recursivelyListFiles('mcp/build/native-host-install')
    .filter((relativePath) => relativePath.endsWith('.js'));
  assert(
    JSON.stringify(actualInstallSourceFiles) === JSON.stringify(phase63InstallSourceFiles),
    'source installer graph is the exact ordered five-file roster',
  );
  assert(
    JSON.stringify(actualInstallCompiledFiles) === JSON.stringify(phase63InstallCompiledFiles),
    'fresh compiled installer graph mirrors the exact ordered five-file roster',
  );
  for (const compiledPath of [
    'mcp/build/native-host-registration.js',
    'mcp/build/install.js',
    'mcp/build/diagnostics.js',
    'mcp/build/index.js',
  ]) {
    assert(fs.existsSync(path.join(repoRoot, compiledPath)),
      `fresh build includes the Phase 63 integration output: ${compiledPath}`);
  }

  const builtNativeGraph = actualNativeCompiledFiles
    .map((relativePath) => readText(`mcp/build/native-host/${relativePath}`))
    .join('\n');
  assert(
    !/com\.fsb\.mcp|native-host-shim|mcp-to-ext|ext-to-mcp|ipc[-_ ]relay|echo[-_ ]mode/iu
      .test(builtNativeGraph),
    'compiled native graph contains no historical shim, relay, or echo-mode authority',
  );
  for (const graphToken of [
    "'bootstrap.ts'",
    "'constants.ts'",
    "'daemon.ts'",
    "'entry.ts'",
    "'index.ts'",
    "'platform.ts'",
    "'protocol.ts'",
    "'runtime-layout.ts'",
    "entry.replace(/\\.ts$/u, '.js')",
  ]) {
    assert(nativeBoundarySource.includes(graphToken),
      `boundary verifier derives source/compiled parity from ${graphToken}`);
  }
  assert(
    nativeBoundarySource.includes("if (argv.length === 0 || (argv.length === 1 && argv[0] === '--all'))")
      && nativeBoundarySource.includes("if (argv.length === 1 && argv[0] === '--source')")
      && nativeBoundarySource.includes("if (argv.length === 1 && argv[0] === '--compiled')"),
    'boundary verifier retains closed source, compiled, and all-mode dispatch',
  );

  assertEqual(
    (buildPreserverSource.match(/\[process\.execPath, npmCliPath, '--prefix', 'mcp', 'run', 'build'\]/g) || []).length,
    1,
    'workspace preserver owns exactly one explicit MCP build argv',
  );
  assert(
    buildPreserverSource.includes('buildBefore = captureTree(buildRoot)')
      && buildPreserverSource.includes('restoreTree(buildRoot, buildBefore)')
      && buildPreserverSource.includes("indexBefore = captureEntry(indexPath, 'Git index')")
      && buildPreserverSource.includes('restoreSingleEntry(indexPath, indexBefore)')
      && buildPreserverSource.includes('shell: false')
      && !/runGit\(\['(?:add|checkout|restore|reset)'/.test(buildPreserverSource),
    'workspace preserver snapshots/restores the complete build and raw index without destructive Git mutation or a shell',
  );
  assertEqual(
    (focusedRunnerSource.match(/innerWrapperPath,\s*'--commands-json'/g) || []).length,
    1,
    'focused runner delegates one closed sequence to the inner workspace preserver',
  );
  assert(
    !focusedRunnerSource.includes('npm --prefix mcp run build &&')
      && !focusedRunnerSource.includes("['npm', '--prefix', 'mcp', 'run', 'build']"),
    'focused runner has no second direct MCP build lifecycle',
  );

  console.log(`\n=== Results: ${passed} passed, ${failed} failed ===`);
  process.exit(failed > 0 ? 1 : 0);
}

run().catch((error) => {
  failed++;
  console.error('  FAIL: Test harness failed:', error);
  console.log(`\n=== Results: ${passed} passed, ${failed} failed ===`);
  process.exit(1);
});
