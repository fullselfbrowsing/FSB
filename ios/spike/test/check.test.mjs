import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { check } from '../check.mjs';

const checkFile = fileURLToPath(new URL('../check.mjs', import.meta.url));

/** Runs `body` with a temporary root that holds `files`. */
function withRoot(files, body) {
  const root = mkdtempSync(join(tmpdir(), 'spike-check-'));
  try {
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, name)), { recursive: true });
      writeFileSync(join(root, name), text);
    }
    return body(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const run = (root) => spawnSync(process.execPath, [checkFile, '--root', root], { encoding: 'utf8' });

/** The command line fails, names the file and does not print `secret`. */
function assertCaught(files, name, secret) {
  withRoot(files, (root) => {
    const result = run(root);
    assert.equal(result.status, 1, `${name} was not caught`);
    assert.ok(result.stderr.includes(name), `the output does not name ${name}: ${result.stderr}`);
    if (secret) assert.ok(!`${result.stdout}${result.stderr}`.includes(secret), 'the output repeats the value');
  });
}

function assertClean(files) {
  withRoot(files, (root) => {
    const result = run(root);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(check(root), []);
  });
}

test('a clean root passes', () => {
  assertClean({
    'FSB/App.swift': 'import SwiftUI\nlet path = "assets/hotspike/a.png"\nlet other = "assets/hot-spike/a.png"\n// A spike in the load, or an unspike/test.\n',
    'FSB/Load.swift': 'let title = "Load spike"\n',
    'spike/Runner/RunTest.swift': 'import XCTest\n',
  });
});

test('a root that is not there fails instead of passing', () => {
  assert.equal(run(join(tmpdir(), 'spike-check-no-such-folder')).status, 2);
});

test('a planted import, path or project name outside the spike fails and names the file', () => {
  assertCaught(
    { 'Packages/FSBPhoneCore/Sources/X.swift': 'import Foundation\nimport FSBSpikeRunner\n' },
    'Packages/FSBPhoneCore/Sources/X.swift',
  );
  assertCaught({ 'FSB/Thing.swift': 'let results = "../spike/harness/results.mjs"\n' }, 'FSB/Thing.swift');
  assertCaught({ 'FSB.xcodeproj/project.pbxproj': 'path = FSBSpike.xcodeproj;\n' }, 'FSB.xcodeproj/project.pbxproj');
});

test('other ways to reach the spike fail too', () => {
  for (const [name, text] of [
    ['FSB/A.swift', '@testable import FSBSpike'],
    ['FSB.xcodeproj/project.pbxproj', '\t\t\tpath = ../spike/Runner;'],
    ['FSB.xcodeproj/project.pbxproj', 'SWIFT_OBJC_BRIDGING_HEADER = spike/Runner/Runner-Bridging-Header.h;'],
    ['FSB.xcodeproj/project.pbxproj', 'HEADER_SEARCH_PATHS = ../spike;'],
    ['FSB.xcodeproj/project.pbxproj', 'INFOPLIST_FILE = spike/Info.plist;'],
    ['FSB.xcodeproj/project.pbxproj', 'HEADER_SEARCH_PATHS = "$(SRCROOT)/spike";'],
    ['FSB.xcworkspace/contents.xcworkspacedata', '<FileRef location = "group:spike/Runner/SpikeTry.m">'],
    ['Packages/FSBAutomation/Package.swift', '.package(path: "../../spike")'],
    ['Package.swift', '.package(path: "spike")'],
    ['package.json', '{"scripts":{"m":"node spike/check.mjs"}}'],
    ['scripts/x.mjs', "execSync('node spike/harness/run.mjs serve');"],
    ['scripts/x.mjs', "await import('file:spike/harness/run.mjs');"],
    ['scripts/x.mjs', "join(root, 'spike', 'harness');"],
    ['scripts/build.sh', 'node spike/harness/run.mjs prepare'],
    ['scripts/build.sh', 'cd "$ROOT" && ./spike/test/run.sh'],
  ]) {
    assertCaught({ [name]: `${text}\n` }, name);
  }
  withRoot({ 'spike/Runner/Wire.swift': 'import Network\n', 'FSB/App.swift': 'import SwiftUI\n' }, (root) => {
    symlinkSync(join(root, 'spike', 'Runner', 'Wire.swift'), join(root, 'FSB', 'Wire.swift'));
    const result = run(root);
    assert.equal(result.status, 1, 'a link into the spike was not caught');
    assert.ok(result.stderr.includes('FSB/Wire.swift'));
  });
});

test('the docs and the planning folder may name the spike', () => {
  assertClean({
    'AGENTS.md': 'Run `node spike/check.mjs`. The project is `spike/FSBSpike.xcodeproj`.\n',
    'DEVICE-GAP.md': 'See "spike/MEASUREMENTS.md".\n',
    '.planning/phases/01-device-test/plan.json': '{"files": ["spike/check.mjs"]}\n',
  });
});

test('a team id in a file of the spike fails, a placeholder passes', () => {
  // Written in two parts, because the check reads this file as well.
  const setting = 'DEVELOPMENT' + '_TEAM';
  const team = 'AB12CD34' + 'EF';
  for (const line of [
    `${setting} = ${team};`,
    `${setting}=${team}`,
    `${setting} = "${team}";`,
    `"${setting}" = '${team}'`,
    `"${setting}[sdk=iphoneos*]" = ${team};`,
    `${'Development' + 'Team'} = ${team};`,
  ]) {
    assertCaught({ 'spike/FSBSpike.xcodeproj/project.pbxproj': `${line}\n` }, 'spike/FSBSpike.xcodeproj/project.pbxproj', team);
  }
  assertCaught({ 'spike/test/planted.mjs': `const line = '${setting}=${team}';\n` }, 'spike/test/planted.mjs', team);
  assertClean({ 'spike/RUNBOOK.md': `xcodebuild ${setting}=<team>\n` });
});

test('a device id or a UUID in a results file fails', () => {
  const udid = '00008150-' + '001A2B3C4D5E6F70';
  const oldUdid = 'a1b2c3d4e5'.repeat(4);
  const uuid = '6F9619FF-8B86-D011-B42D-' + '00C04FC964FF';
  for (const id of [udid, oldUdid, uuid, uuid.toLowerCase()]) {
    assertCaught({ 'spike/results/first-a.jsonl': `{"value":{"target":"${id}"}}\n` }, 'spike/results/first-a.jsonl', id);
  }
  assertClean({ 'spike/results/first-a.jsonl': '{"run":"0a1b2c3d","rseq":4}\n' });
});

test('a symlink loop does not hang', () => {
  withRoot({ 'FSB/App.swift': 'import SwiftUI\n', 'spike/check.txt': 'x\n' }, (root) => {
    symlinkSync(root, join(root, 'FSB', 'loop'));
    symlinkSync(join(root, 'FSB'), join(root, 'spike', 'loop'));
    symlinkSync('nowhere', join(root, 'FSB', 'broken'));
    const result = spawnSync(process.execPath, [checkFile, '--root', root], { encoding: 'utf8', timeout: 60_000 });
    assert.equal(result.signal, null, 'the check did not end');
  });
});

test('this repository passes', () => {
  const result = spawnSync(process.execPath, [checkFile], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
});

test('an emoji in a source, script or document of the spike fails and names the file', () => {
  for (const [name, one] of [
    ['spike/harness/x.mjs', '\u{1f600}'], ['spike/Runner/X.swift', '\u{1f1f0}\u{1f1f7}'], ['spike/harness/scripts/x.json', '\u2705'],
    ['spike/results/x.md', '\u26a0\ufe0f'], ['spike/App/X.swift', '\u2600'], ['spike/App/Y.swift', '\u27bf'], ['spike/x.md', '\u{1faff}'],
  ]) assertCaught({ [name]: `a text with ${one} in it\n` }, name, one);
  assertClean({
    'spike/harness/x.mjs': "const face = '\\u{1f600}'; // \u00e9, \uc548, \u2192, \u2026\n",
    'spike/x.png': '\u{1f600}',
    'FSB/App.swift': '// \u{1f600}\n',
  });
});
