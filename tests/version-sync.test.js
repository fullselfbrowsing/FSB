'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const repositoryRoot = path.resolve(__dirname, '..');
const scriptPath = path.join(repositoryRoot, 'scripts', 'sync-product-version.mjs');

const extensionExclusiveTargets = [
  'extension/manifest.json',
  'package.json',
  'package-lock.json',
  'showcase/angular/package.json',
  'showcase/angular/package-lock.json',
  'showcase/angular/src/app/core/seo/version.ts',
  'showcase/server/package.json',
  'showcase/server/package-lock.json',
  'skills/fsb/SKILL.md',
  'extension/README.md',
  'showcase/about.html',
  'skills/fsb/references/multi-agent-contract.md',
  'store-assets/chrome-web-store/listing-copy.md',
];

const mcpExclusiveTargets = [
  'skills/fsb/.mcp.json',
  'mcp/package.json',
  'mcp/package-lock.json',
  'mcp/server.json',
  'mcp/build/version.d.ts',
  'mcp/build/version.js',
  'mcp/src/version.ts',
  'mcp/native-host/runtime-integrity.json',
  'mcp/CHANGELOG.md',
  'gemini-extension.json',
  'plugins/claude/.claude-plugin/plugin.json',
  'plugins/claude/.mcp.json',
  'plugins/claude/README.md',
];

function run(args, root = repositoryRoot) {
  return spawnSync(process.execPath, [scriptPath, ...args], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, FSB_VERSION_SYNC_ROOT: root },
  });
}

function sha256(pathname) {
  return crypto.createHash('sha256').update(fs.readFileSync(pathname)).digest('hex');
}

function targetDigests(root, targets) {
  return Object.fromEntries(targets.map((target) => [target, sha256(path.join(root, target))]));
}

function copyTarget(root, relativePath) {
  const destination = path.join(root, relativePath);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.copyFileSync(path.join(repositoryRoot, relativePath), destination);
}

function readJson(root, relativePath) {
  return JSON.parse(fs.readFileSync(path.join(root, relativePath), 'utf8'));
}

function writeJson(root, relativePath, value) {
  fs.writeFileSync(path.join(root, relativePath), `${JSON.stringify(value, null, 2)}\n`);
}

function prepareExtensionChangelog(root, version) {
  const pathname = path.join(root, 'CHANGELOG.md');
  const source = fs.readFileSync(pathname, 'utf8');
  fs.writeFileSync(
    pathname,
    source.replace(
      /The extension version is `\d+\.\d+\.\d+`/u,
      `The extension version is \`${version}\``,
    ).replace(
      /^## v\d+\.\d+\.\d+\b/mu,
      `## v${version} — Fixture Extension Release — 2026-08-11\n\nFixture extension release notes.\n\n$&`,
    ),
  );
}

function prepareMcpChangelog(root, version) {
  const pathname = path.join(root, 'mcp/CHANGELOG.md');
  const source = fs.readFileSync(pathname, 'utf8');
  fs.writeFileSync(
    pathname,
    source.replace(
      /^<a id="v\d+\.\d+\.\d+"><\/a>$/mu,
      `<a id="v${version}"></a>\n\n## ${version} (2026-08-11)\n\nFixture MCP release notes for \`fsb-mcp-server@${version}\`.\n\n$&`,
    ),
  );
}

function lockWithoutReleaseVersion(lock) {
  const copy = structuredClone(lock);
  delete copy.version;
  if (copy.packages?.['']) delete copy.packages[''].version;
  return copy;
}

function nextPatch(version) {
  const parts = version.split('.').map(Number);
  parts[2] += 1;
  return parts.join('.');
}

function assertIncludes(actual, expected) {
  assert(actual.includes(expected), `Expected ${JSON.stringify(expected)} in:\n${actual}`);
}

function main() {
  const currentExtensionVersion = readJson(repositoryRoot, 'extension/manifest.json').version;
  const currentMcpVersion = readJson(repositoryRoot, 'mcp/package.json').version;
  const nextExtensionVersion = nextPatch(currentExtensionVersion);
  const nextMcpVersion = nextPatch(currentMcpVersion);
  const rollbackExtensionVersion = nextPatch(nextExtensionVersion);
  const liveCheck = run(['--check']);
  assert.equal(liveCheck.status, 0, liveCheck.stderr || liveCheck.stdout);
  assertIncludes(liveCheck.stdout, `extension ${currentExtensionVersion}; MCP ${currentMcpVersion}`);

  const targetResult = run(['--print-targets']);
  assert.equal(targetResult.status, 0, targetResult.stderr);
  const targets = JSON.parse(targetResult.stdout);
  assert(Array.isArray(targets) && targets.length > 20, 'version target inventory is populated');
  assert(targets.includes('mcp/build/version.js'), 'compiled MCP runtime is managed');
  assert(targets.includes('.github/workflows/chrome-extension.yml'), 'extension workflow is managed');
  assert(targets.includes('.github/workflows/npm-publish.yml'), 'MCP workflow is managed');

  const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'fsb-version-sync-'));
  try {
    for (const target of targets) copyTarget(fixtureRoot, target);

    const originalDigests = targetDigests(fixtureRoot, targets);
    for (const [domain, invalid] of [
      ['extension', '1.2'],
      ['extension', '1.2.3-beta.1'],
      ['extension', '01.2.3'],
      ['extension', '65536.0.0'],
      ['mcp', '1.2'],
      ['mcp', '1.2.3-beta.1'],
    ]) {
      const result = run([domain, invalid], fixtureRoot);
      assert.notEqual(result.status, 0, `${domain} ${invalid} unexpectedly passed validation`);
      assert.match(result.stderr, /version-sync:/u);
      assert.deepEqual(
        targetDigests(fixtureRoot, targets),
        originalDigests,
        `${domain} ${invalid} changed a release target`,
      );
    }

    const beforeUnpreparedExtension = targetDigests(fixtureRoot, targets);
    const unpreparedExtension = run(['extension', nextExtensionVersion], fixtureRoot);
    assert.notEqual(unpreparedExtension.status, 0, 'extension setter accepted a missing changelog entry');
    assertIncludes(unpreparedExtension.stderr, `author the ${nextExtensionVersion} entry at the top of CHANGELOG.md`);
    assert.doesNotMatch(unpreparedExtension.stderr, /mcp\/CHANGELOG\.md/u);
    assert.deepEqual(
      targetDigests(fixtureRoot, targets),
      beforeUnpreparedExtension,
      'unprepared extension release changed a target',
    );

    prepareExtensionChangelog(fixtureRoot, nextExtensionVersion);
    const readmePath = path.join(fixtureRoot, 'extension/README.md');
    const validReadme = fs.readFileSync(readmePath, 'utf8');
    fs.writeFileSync(
      readmePath,
      validReadme.replace(/FSB v\d+\.\d+\.\d+/u, 'FSB'),
    );
    const beforeMalformedExtension = targetDigests(fixtureRoot, targets);
    const malformedExtension = run(['extension', nextExtensionVersion], fixtureRoot);
    assert.notEqual(malformedExtension.status, 0, 'extension setter accepted a malformed surface');
    assert.match(malformedExtension.stderr, /README\.md: expected exactly one extension README current version/u);
    assert.deepEqual(
      targetDigests(fixtureRoot, targets),
      beforeMalformedExtension,
      'failed extension preflight left partial writes',
    );
    fs.writeFileSync(readmePath, validReadme);

    const mcpBeforeExtensionSet = targetDigests(fixtureRoot, mcpExclusiveTargets);
    const extensionLocks = [
      'package-lock.json',
      'showcase/angular/package-lock.json',
      'showcase/server/package-lock.json',
    ];
    const preservedExtensionLocks = Object.fromEntries(extensionLocks.map((relativePath) => [
      relativePath,
      lockWithoutReleaseVersion(readJson(fixtureRoot, relativePath)),
    ]));
    const extensionSet = run(['extension', nextExtensionVersion], fixtureRoot);
    assert.equal(extensionSet.status, 0, extensionSet.stderr || extensionSet.stdout);
    assertIncludes(extensionSet.stdout, `version-set:extension: updated ${nextExtensionVersion}`);
    assert.deepEqual(
      targetDigests(fixtureRoot, mcpExclusiveTargets),
      mcpBeforeExtensionSet,
      'extension setter changed MCP-owned files',
    );
    assert.equal(readJson(fixtureRoot, 'extension/manifest.json').version, nextExtensionVersion);
    assert.equal(readJson(fixtureRoot, 'extension/manifest.json').name, '__MSG_ext_name__');
    assert.equal(readJson(fixtureRoot, 'extension/manifest.json').description, '__MSG_ext_description__');
    for (const [packagePath, lockPath] of [
      ['package.json', 'package-lock.json'],
      ['showcase/angular/package.json', 'showcase/angular/package-lock.json'],
      ['showcase/server/package.json', 'showcase/server/package-lock.json'],
    ]) {
      assert.equal(readJson(fixtureRoot, packagePath).version, nextExtensionVersion, packagePath);
      const lock = readJson(fixtureRoot, lockPath);
      assert.equal(lock.version, nextExtensionVersion, `${lockPath} top-level version`);
      assert.equal(lock.packages[''].version, nextExtensionVersion, `${lockPath} root version`);
      assert.deepEqual(
        lockWithoutReleaseVersion(lock),
        preservedExtensionLocks[lockPath],
        `${lockPath} dependencies changed`,
      );
    }
    const mixedCheck = run(['--check'], fixtureRoot);
    assert.equal(mixedCheck.status, 0, mixedCheck.stderr || mixedCheck.stdout);
    assertIncludes(mixedCheck.stdout, `extension ${nextExtensionVersion}; MCP ${currentMcpVersion}`);

    const beforeUnpreparedMcp = targetDigests(fixtureRoot, targets);
    const unpreparedMcp = run(['mcp', nextMcpVersion], fixtureRoot);
    assert.notEqual(unpreparedMcp.status, 0, 'MCP setter accepted a missing changelog entry');
    assertIncludes(unpreparedMcp.stderr, `author the ${nextMcpVersion} entry at the top of mcp/CHANGELOG.md`);
    assert.doesNotMatch(unpreparedMcp.stderr, /top of CHANGELOG\.md/u);
    assert.deepEqual(
      targetDigests(fixtureRoot, targets),
      beforeUnpreparedMcp,
      'unprepared MCP release changed a target',
    );

    prepareMcpChangelog(fixtureRoot, nextMcpVersion);
    const preparedMcpChangelog = fs.readFileSync(path.join(fixtureRoot, 'mcp/CHANGELOG.md'), 'utf8');
    const extensionBeforeMcpSet = targetDigests(fixtureRoot, extensionExclusiveTargets);
    const preservedMcpLock = lockWithoutReleaseVersion(readJson(fixtureRoot, 'mcp/package-lock.json'));
    const mcpSet = run(['mcp', nextMcpVersion], fixtureRoot);
    assert.equal(mcpSet.status, 0, mcpSet.stderr || mcpSet.stdout);
    assertIncludes(mcpSet.stdout, `version-set:mcp: updated ${nextMcpVersion}`);
    assert.deepEqual(
      targetDigests(fixtureRoot, extensionExclusiveTargets),
      extensionBeforeMcpSet,
      'MCP setter changed extension-owned files',
    );
    assert.equal(
      fs.readFileSync(path.join(fixtureRoot, 'mcp/CHANGELOG.md'), 'utf8'),
      preparedMcpChangelog,
      'MCP setter rewrote changelog history',
    );

    const mcpPackage = readJson(fixtureRoot, 'mcp/package.json');
    const mcpLock = readJson(fixtureRoot, 'mcp/package-lock.json');
    const server = readJson(fixtureRoot, 'mcp/server.json');
    const integrity = readJson(fixtureRoot, 'mcp/native-host/runtime-integrity.json');
    assert.equal(mcpPackage.version, nextMcpVersion);
    assert.equal(mcpLock.version, nextMcpVersion);
    assert.equal(mcpLock.packages[''].version, nextMcpVersion);
    assert.deepEqual(lockWithoutReleaseVersion(mcpLock), preservedMcpLock, 'MCP dependencies changed');
    assert.equal(server.version, nextMcpVersion);
    assert.equal(server.packages[0].version, nextMcpVersion);
    assert.equal(integrity.packageVersion, nextMcpVersion);
    assert.equal(integrity.lockSha256, sha256(path.join(fixtureRoot, 'mcp/package-lock.json')));
    assertIncludes(
      fs.readFileSync(path.join(fixtureRoot, 'mcp/build/version.js'), 'utf8'),
      `FSB_MCP_VERSION = '${nextMcpVersion}'`,
    );
    assertIncludes(
      fs.readFileSync(path.join(fixtureRoot, 'mcp/build/version.d.ts'), 'utf8'),
      `FSB_MCP_VERSION = "${nextMcpVersion}"`,
    );

    const claudePlugin = readJson(fixtureRoot, 'plugins/claude/.claude-plugin/plugin.json');
    const claudePluginMcp = readJson(fixtureRoot, 'plugins/claude/.mcp.json');
    const claudePluginReadme = fs.readFileSync(path.join(fixtureRoot, 'plugins/claude/README.md'), 'utf8');
    assert.equal(claudePlugin.version, nextMcpVersion, 'Claude plugin version follows the MCP version');
    assert.deepEqual(
      claudePluginMcp.mcpServers.fsb.args,
      ['-y', `fsb-mcp-server@${nextMcpVersion}`],
      'Claude plugin launcher pin follows the MCP version',
    );
    const readmePins = claudePluginReadme.match(/fsb-mcp-server@\d+\.\d+\.\d+/gu) || [];
    assert(readmePins.length > 0, 'Claude plugin README keeps its pinned commands');
    assert(
      readmePins.every((pin) => pin === `fsb-mcp-server@${nextMcpVersion}`),
      'Claude plugin README pins follow the MCP version',
    );

    const independentCheck = run(['--check'], fixtureRoot);
    assert.equal(independentCheck.status, 0, independentCheck.stderr || independentCheck.stdout);
    assertIncludes(independentCheck.stdout, `extension ${nextExtensionVersion}; MCP ${nextMcpVersion}`);

    const firstSetDigests = targetDigests(fixtureRoot, targets);
    const secondExtensionSet = run(['extension', nextExtensionVersion], fixtureRoot);
    const secondMcpSet = run(['mcp', nextMcpVersion], fixtureRoot);
    assert.equal(secondExtensionSet.status, 0, secondExtensionSet.stderr || secondExtensionSet.stdout);
    assert.equal(secondMcpSet.status, 0, secondMcpSet.stderr || secondMcpSet.stdout);
    assertIncludes(secondExtensionSet.stdout, `already synchronized at ${nextExtensionVersion}`);
    assertIncludes(secondMcpSet.stdout, `already synchronized at ${nextMcpVersion}`);
    assert.deepEqual(targetDigests(fixtureRoot, targets), firstSetDigests, 'idempotent setters changed output');

    const synchronizedReadme = fs.readFileSync(readmePath, 'utf8');
    fs.writeFileSync(
      readmePath,
      synchronizedReadme.replace(`FSB v${nextExtensionVersion}`, 'FSB v9.9.9'),
    );
    const extensionDrift = run(['--check'], fixtureRoot);
    assert.notEqual(extensionDrift.status, 0, 'check accepted extension public-surface drift');
    assert.match(extensionDrift.stderr, /README\.md: differs from the independent version setters/u);
    fs.writeFileSync(readmePath, synchronizedReadme);

    const serverPath = path.join(fixtureRoot, 'mcp/server.json');
    const synchronizedServer = readJson(fixtureRoot, 'mcp/server.json');
    writeJson(fixtureRoot, 'mcp/server.json', { ...synchronizedServer, version: '9.9.9' });
    const mcpDrift = run(['--check'], fixtureRoot);
    assert.notEqual(mcpDrift.status, 0, 'check accepted MCP metadata drift');
    assertIncludes(mcpDrift.stderr, `MCP server metadata version: expected ${nextMcpVersion}, got 9.9.9`);
    fs.writeFileSync(serverPath, `${JSON.stringify(synchronizedServer, null, 2)}\n`);

    const pluginMcpPath = path.join(fixtureRoot, 'plugins/claude/.mcp.json');
    const synchronizedPluginMcp = fs.readFileSync(pluginMcpPath, 'utf8');
    fs.writeFileSync(pluginMcpPath, synchronizedPluginMcp.replace(`fsb-mcp-server@${nextMcpVersion}`, 'fsb-mcp-server@latest'));
    const pluginPinDrift = run(['--check'], fixtureRoot);
    assert.notEqual(pluginPinDrift.status, 0, 'check accepted an unpinned Claude plugin launcher');
    assertIncludes(pluginPinDrift.stderr, 'plugins/claude/.mcp.json must launch "npx -y fsb-mcp-server@X.Y.Z"');
    fs.writeFileSync(pluginMcpPath, synchronizedPluginMcp);

    const pluginManifestPath = path.join(fixtureRoot, 'plugins/claude/.claude-plugin/plugin.json');
    const synchronizedPluginManifest = readJson(fixtureRoot, 'plugins/claude/.claude-plugin/plugin.json');
    writeJson(fixtureRoot, 'plugins/claude/.claude-plugin/plugin.json', { ...synchronizedPluginManifest, version: '9.9.9' });
    const pluginVersionDrift = run(['--check'], fixtureRoot);
    assert.notEqual(pluginVersionDrift.status, 0, 'check accepted Claude plugin version drift');
    assertIncludes(pluginVersionDrift.stderr, `Claude plugin manifest version: expected ${nextMcpVersion}, got 9.9.9`);
    fs.writeFileSync(pluginManifestPath, `${JSON.stringify(synchronizedPluginManifest, null, 2)}\n`);

    const installSourcePath = path.join(fixtureRoot, 'mcp/src/install.ts');
    const synchronizedInstall = fs.readFileSync(installSourcePath, 'utf8');
    fs.writeFileSync(
      installSourcePath,
      synchronizedInstall.replace('Arguments: -y fsb-mcp-server@latest', 'Arguments: -y fsb-mcp-server'),
    );
    const pinDrift = run(['--check'], fixtureRoot);
    assert.notEqual(pinDrift.status, 0, 'check accepted an unpinned MCP command');
    assert.match(pinDrift.stderr, /mcp\/src\/install\.ts: contains an unpinned npx MCP command/u);
    fs.writeFileSync(installSourcePath, synchronizedInstall);

    const mcpReadmePath = path.join(fixtureRoot, 'mcp/docs/releases.md');
    const synchronizedMcpReadme = fs.readFileSync(mcpReadmePath, 'utf8');
    fs.writeFileSync(
      mcpReadmePath,
      synchronizedMcpReadme + '\n' + synchronizedMcpReadme.split('\n').find(line => line.startsWith('This source release pairs')),
    );
    const duplicateHeading = run(['--check'], fixtureRoot);
    assert.notEqual(duplicateHeading.status, 0, 'check accepted duplicate MCP release headings');
    assert.match(duplicateHeading.stderr, /expected exactly one current compatibility pair/u);
    fs.writeFileSync(mcpReadmePath, synchronizedMcpReadme);

    if (process.platform !== 'win32') {
      prepareExtensionChangelog(fixtureRoot, rollbackExtensionVersion);
      const beforeCommitFailure = targetDigests(fixtureRoot, targets);
      const rootLockPath = path.join(fixtureRoot, 'package-lock.json');
      fs.chmodSync(rootLockPath, 0o444);
      const commitFailure = run(['extension', rollbackExtensionVersion], fixtureRoot);
      fs.chmodSync(rootLockPath, 0o644);
      assert.notEqual(commitFailure.status, 0, 'read-only target did not fail the commit');
      assert.match(commitFailure.stderr, /could not commit version updates/u);
      assert.deepEqual(
        targetDigests(fixtureRoot, targets),
        beforeCommitFailure,
        'commit failure did not roll back prior writes',
      );
    }

    const mcpWorkflow = fs.readFileSync(path.join(fixtureRoot, '.github/workflows/npm-publish.yml'), 'utf8');
    const extensionWorkflow = fs.readFileSync(path.join(fixtureRoot, '.github/workflows/chrome-extension.yml'), 'utf8');
    assert.match(mcpWorkflow, /- 'mcp-v\*'/u);
    assert.doesNotMatch(mcpWorkflow, /- 'extension-v\*'/u);
    assert.doesNotMatch(mcpWorkflow, /^\s+- 'v\*'$/mu);
    assert.match(extensionWorkflow, /- 'extension-v\*'/u);
    assert.doesNotMatch(extensionWorkflow, /- 'mcp-v\*'/u);
    assert.match(extensionWorkflow, /fsb-extension-v\$\{\{ steps\.extension-version\.outputs\.version \}\}\.zip/u);
    assert.match(mcpWorkflow, /fsb-mcp-server-\$\{packageManifest\.version\}-release-metadata\.json/u);
  } finally {
    fs.rmSync(fixtureRoot, { recursive: true, force: true });
  }

  console.log('version-sync: PASS');
}

main();
