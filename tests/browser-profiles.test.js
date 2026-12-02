'use strict';

/**
 * Browser and profile names for list_browsers (mcp/src/browser-profiles.ts).
 *
 * No extension API gives a profile's name, so the MCP server reads the
 * browser's own files: the names in `<user data>/Local State`, and the install
 * id each FSB install keeps in its profile's
 * `Local Extension Settings/<extension id>/` storage. This locks:
 *   1. finding an install's profile, from a log or a table, in Chrome and
 *      Brave, and in the Linux and Windows folders;
 *   2. what it will not do: name a copied profile, follow a link, read an
 *      oversized file, return the account fields beside a name, or read
 *      anything when FSB_PROFILE_NAMES=0;
 *   3. caching: a rename shows at once, a miss is not searched again at once;
 *   4. otherProfiles: the profiles that have FSB but are not connected, and why.
 *
 * Needs `npm --prefix mcp run build` first: it loads mcp/build.
 *
 * Run: node tests/browser-profiles.test.js
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

const BUILD = path.join(__dirname, '..', 'mcp', 'build');
const load = (file) => import(pathToFileURL(path.join(BUILD, file)).href);

let passed = 0;
let failed = 0;
function check(cond, msg) {
  if (cond) { passed++; console.log('  PASS:', msg); }
  else { failed++; console.error('  FAIL:', msg); }
}
function checkEqual(actual, expected, msg) {
  check(actual === expected, `${msg} (expected: ${JSON.stringify(expected)}, got: ${JSON.stringify(actual)})`);
}

// An unpacked build's extension id, and the Web Store build's.
const DESKTOP = 'abcdefghijklmnopabcdefghijklmnop';
const STORE = 'badgafnfchcihdfnjneklogedcdkmjfk';
const WORK_ID = '4187c196-3c4b-4778-b904-a7ad83023d2e';
const HOME_ID = '9a0c11d2-0f6e-4d1c-8a53-0d3a2f1c9e77';
const BRAVE_ID = '082963c4-1111-4222-8333-444455556666';
const SPARE_ID = 'ffffffff-2222-4333-8444-555566667777';

function write(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

// Bytes as chrome.storage.local leaves them in a LevelDB file: the id among
// other bytes, not on a line of its own.
function storage(id) {
  return Buffer.concat([
    Buffer.from([0x01, 0x00, 0x02, 0x7f]),
    Buffer.from('mcpInstallInstanceId'),
    Buffer.from([0x00, 0x26]),
    Buffer.from(JSON.stringify(id)),
    Buffer.alloc(48, 0x5a),
  ]);
}

// Local State as a browser writes it: each profile carries account fields
// beside its name, which must never come back.
function localState(profiles) {
  return JSON.stringify({
    browser: { last_known_google_url: 'https://www.google.com/' },
    profile: {
      info_cache: Object.fromEntries(Object.entries(profiles).map(([directory, name]) => [
        directory,
        { name, user_name: 'someone@example.com', gaia_name: 'Some One', gaia_given_name: 'Some' },
      ])),
      last_used: 'Default',
    },
  });
}

function bump(file, seconds) {
  const when = new Date(Date.now() + seconds * 1000);
  fs.utimesSync(file, when, when);
}

// A finder over an in-memory tree, for the Windows layout and for counting reads.
function memoryFiles(entries, win = true) {
  const api = win ? path.win32 : path.posix;
  const files = new Map(Object.entries(entries).map(([name, bytes]) => [name, Buffer.from(bytes)]));
  const directories = new Set();
  for (const name of files.keys()) {
    let dir = api.dirname(name);
    while (dir && !directories.has(dir) && dir !== api.dirname(dir)) {
      directories.add(dir);
      dir = api.dirname(dir);
    }
  }
  const calls = [];
  return {
    calls,
    listDirectory: async (pathname) => {
      calls.push(['list', pathname]);
      if (!directories.has(pathname)) return null;
      const children = new Set();
      for (const name of [...files.keys(), ...directories]) {
        if (api.dirname(name) === pathname) children.add(api.basename(name));
      }
      return [...children];
    },
    isDirectory: async (pathname) => { calls.push(['dir', pathname]); return directories.has(pathname); },
    statFile: async (pathname) => {
      calls.push(['stat', pathname]);
      const bytes = files.get(pathname);
      return bytes ? { size: bytes.length, mtimeMs: 1 } : null;
    },
    readFile: async (pathname) => {
      calls.push(['read', pathname]);
      const bytes = files.get(pathname);
      if (!bytes) throw new Error('ENOENT');
      return bytes;
    },
  };
}

async function main() {
  const { createBrowserProfileFinder } = await load('browser-profiles.js');
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'fsb-profiles-')));
  try {
    const chrome = path.join(home, 'Library', 'Application Support', 'Google', 'Chrome');
    const brave = path.join(home, 'Library', 'Application Support', 'BraveSoftware', 'Brave-Browser');
    const chromeState = path.join(chrome, 'Local State');
    write(chromeState, localState({
      Default: 'Work',
      'Profile 2': 'Home',
      'Profile 3': 'Shared',
      'Profile 4': 'Shared',
      'Profile 5': 'Old',
    }));
    write(path.join(chrome, 'Default', 'Local Extension Settings', DESKTOP, '000003.log'), storage(WORK_ID));
    write(path.join(chrome, 'Default', 'Local Extension Settings', DESKTOP, 'LOCK'), '');
    write(path.join(chrome, 'Profile 2', 'Local Extension Settings', DESKTOP, '000005.ldb'), storage(HOME_ID));
    write(path.join(chrome, 'Profile 2', 'Local Extension Settings', DESKTOP, '000007.log'), Buffer.alloc(32, 1));
    write(path.join(chrome, 'Profile 3', 'Extensions', STORE, '0.9.95_0', 'manifest.json'), '{}');
    write(path.join(chrome, 'Profile 4', 'Local Extension Settings', DESKTOP, '000003.log'), storage(SPARE_ID));
    write(path.join(chrome, 'Profile 5', 'Preferences'), '{}');
    write(path.join(brave, 'Local State'), localState({ Default: 'Personal' }));
    write(path.join(brave, 'Default', 'Local Extension Settings', DESKTOP, '000011.ldb'), storage(BRAVE_ID));

    let clock = 1_000_000;
    const finder = createBrowserProfileFinder({
      platform: 'darwin',
      homeDirectory: home,
      environment: {},
      now: () => clock,
    });

    console.log('\n=== 1. an install\'s profile ===');
    {
      const work = await finder.placeOf(DESKTOP, WORK_ID);
      checkEqual(JSON.stringify(work), JSON.stringify({ browserName: 'Chrome', profileName: 'Work', profileDirectory: 'Default' }),
        'an install whose id is in a profile\'s storage log is named by that profile');
      checkEqual(Object.keys(work).join(','), 'browserName,profileName,profileDirectory', 'and nothing else comes back: no account fields');
      const homeProfile = await finder.placeOf(DESKTOP, HOME_ID);
      checkEqual(`${homeProfile.profileName}/${homeProfile.profileDirectory}`, 'Home/Profile 2', 'an id in a compacted table is found too');
      const braveProfile = await finder.placeOf(DESKTOP, BRAVE_ID);
      checkEqual(`${braveProfile.browserName}/${braveProfile.profileName}/${braveProfile.profileDirectory}`, 'Brave/Personal/Default',
        'the same build in Brave is named as Brave, with Brave\'s profile');
      checkEqual(await finder.placeOf(STORE, WORK_ID), null, 'the id is looked for only in the storage of the build that reported it');
      checkEqual(await finder.placeOf('not-an-extension-id', WORK_ID), null, 'a malformed extension id is not looked up');
      checkEqual(await finder.placeOf(DESKTOP, '../../etc'), null, 'nor a malformed install id');
      checkEqual(await finder.placeOf(DESKTOP, null), null, 'nor a build that reports none');
    }

    console.log('\n=== 2. a rename, and a miss ===');
    {
      write(chromeState, localState({ Default: 'Work', 'Profile 2': 'Family', 'Profile 3': 'Shared', 'Profile 4': 'Shared', 'Profile 5': 'Old' }));
      bump(chromeState, 5);
      checkEqual((await finder.placeOf(DESKTOP, HOME_ID)).profileName, 'Family', 'a profile renamed in the browser shows its new name at once');

      const lateId = 'c0ffee00-aaaa-4bbb-8ccc-dddddddddddd';
      checkEqual(await finder.placeOf(DESKTOP, lateId), null, 'an install found nowhere has no name');
      write(path.join(chrome, 'Profile 5', 'Local Extension Settings', DESKTOP, '000003.log'), storage(lateId));
      checkEqual(await finder.placeOf(DESKTOP, lateId), null, 'and is not searched for again at once');
      clock += 61_000;
      checkEqual((await finder.placeOf(DESKTOP, lateId)).profileDirectory, 'Profile 5', 'but is a minute later');
      fs.rmSync(path.join(chrome, 'Profile 5', 'Local Extension Settings'), { recursive: true, force: true });
    }

    console.log('\n=== 3. what it will not read ===');
    {
      // A copied profile folder carries the same id: neither copy can be named.
      const copy = path.join(chrome, 'Profile 5', 'Local Extension Settings', DESKTOP, '000003.log');
      write(copy, storage(WORK_ID));
      const fresh = createBrowserProfileFinder({ platform: 'darwin', homeDirectory: home, environment: {} });
      checkEqual(await fresh.placeOf(DESKTOP, WORK_ID), null, 'an id found in two profiles names neither');
      fs.rmSync(path.join(chrome, 'Profile 5', 'Local Extension Settings'), { recursive: true, force: true });

      const linkedId = 'abcdef12-3456-4789-8abc-def012345678';
      const outside = path.join(home, 'elsewhere.log');
      write(outside, storage(linkedId));
      const linkFolder = path.join(chrome, 'Profile 5', 'Local Extension Settings', DESKTOP);
      fs.mkdirSync(linkFolder, { recursive: true });
      let linked = true;
      try { fs.symlinkSync(outside, path.join(linkFolder, '000009.log')); } catch { linked = false; }
      if (linked) {
        checkEqual(await fresh.placeOf(DESKTOP, linkedId), null, 'a storage file that is a link is not followed');
      } else {
        check(true, 'a storage file that is a link is not followed (links cannot be made here; skipped)');
      }
      fs.rmSync(path.join(chrome, 'Profile 5', 'Local Extension Settings'), { recursive: true, force: true });

      const bigId = '0b1b1b1b-2222-4333-8444-555566667777';
      const big = path.join(chrome, 'Profile 5', 'Local Extension Settings', DESKTOP, '000013.ldb');
      write(big, storage(bigId));
      fs.truncateSync(big, 65 * 1024 * 1024);
      checkEqual(await fresh.placeOf(DESKTOP, bigId), null, 'a storage file over 64 MB is not read');
      fs.rmSync(path.join(chrome, 'Profile 5', 'Local Extension Settings'), { recursive: true, force: true });

      const counted = memoryFiles({}, false);
      const off = createBrowserProfileFinder({
        platform: 'darwin',
        homeDirectory: home,
        environment: { FSB_PROFILE_NAMES: '0' },
        files: counted,
      });
      checkEqual(await off.placeOf(DESKTOP, WORK_ID), null, 'FSB_PROFILE_NAMES=0 gives no name');
      checkEqual((await off.otherProfiles([{ kind: 'chrome', extensionId: DESKTOP, installInstanceId: WORK_ID }])).length, 0, 'and no other profiles');
      checkEqual(counted.calls.length, 0, 'and reads nothing at all');
    }

    console.log('\n=== 4. other platforms ===');
    {
      const linuxHome = path.join(home, 'linux-home');
      write(path.join(linuxHome, '.config', 'google-chrome', 'Local State'), localState({ Default: 'Laptop' }));
      write(path.join(linuxHome, '.config', 'google-chrome', 'Default', 'Local Extension Settings', DESKTOP, '000003.log'), storage(WORK_ID));
      const linux = createBrowserProfileFinder({ platform: 'linux', homeDirectory: linuxHome, environment: {} });
      checkEqual((await linux.placeOf(DESKTOP, WORK_ID)).profileName, 'Laptop', 'Linux: Chrome\'s profiles under ~/.config/google-chrome');

      const userData = 'C:\\Users\\me\\AppData\\Local\\Microsoft\\Edge\\User Data';
      const windowsFiles = memoryFiles({
        [`${userData}\\Local State`]: localState({ 'Profile 1': 'Office' }),
        [`${userData}\\Profile 1\\Local Extension Settings\\${DESKTOP}\\000004.log`]: storage(HOME_ID),
      });
      const windows = createBrowserProfileFinder({
        platform: 'win32',
        homeDirectory: 'C:\\Users\\me',
        localAppData: 'C:\\Users\\me\\AppData\\Local',
        environment: {},
        files: windowsFiles,
      });
      const office = await windows.placeOf(DESKTOP, HOME_ID);
      checkEqual(`${office.browserName}/${office.profileName}/${office.profileDirectory}`, 'Edge/Office/Profile 1', 'Windows: Edge\'s profiles under %LOCALAPPDATA%');
      const noAppData = createBrowserProfileFinder({ platform: 'win32', homeDirectory: 'C:\\Users\\me', environment: {}, files: windowsFiles });
      checkEqual(await noAppData.placeOf(DESKTOP, HOME_ID), null, 'and nothing is found without %LOCALAPPDATA%');
      const unknown = createBrowserProfileFinder({ platform: 'freebsd', homeDirectory: home, environment: {} });
      checkEqual(await unknown.placeOf(DESKTOP, WORK_ID), null, 'a platform with no known folders finds nothing, without failing');
    }

    console.log('\n=== 5. otherProfiles ===');
    {
      const others = createBrowserProfileFinder({ platform: 'darwin', homeDirectory: home, environment: {} });
      const attached = [
        { kind: 'chrome', extensionId: DESKTOP, installInstanceId: WORK_ID },
        { kind: 'chrome', extensionId: DESKTOP, installInstanceId: BRAVE_ID },
        { kind: 'safari', extensionId: 'com.example.fsb', installInstanceId: SPARE_ID },
      ];
      const listed = await others.otherProfiles(attached);
      const byFolder = Object.fromEntries(listed.map((item) => [`${item.browserName}/${item.profileDirectory}`, item]));
      checkEqual(Object.keys(byFolder).sort().join(','), 'Chrome/Profile 2,Chrome/Profile 3,Chrome/Profile 4',
        'every profile with FSB that is not connected is listed, and connected ones and profiles without FSB are not');
      checkEqual(byFolder['Chrome/Profile 2'].state, 'not_connected', 'a profile with the connected build that is not attached is "not connected"');
      check(/may be closed/.test(byFolder['Chrome/Profile 2'].reason), 'with why that may be');
      checkEqual(byFolder['Chrome/Profile 3'].state, 'different_build', 'a profile with another build is a different build');
      checkEqual(byFolder['Chrome/Profile 3'].extensionId, STORE, 'named by its extension');
      check(byFolder['Chrome/Profile 3'].reason.includes(DESKTOP) && /One build connects at a time/.test(byFolder['Chrome/Profile 3'].reason),
        'and the reason says which build is connected instead');
      checkEqual(`${byFolder['Chrome/Profile 3'].profileName}|${byFolder['Chrome/Profile 4'].profileName}`, 'Shared|Shared',
        'two profiles with the same name keep their own folders');
      check(!listed.some((item) => 'user_name' in item || 'gaia_name' in item), 'no account fields come back');

      const legacy = await createBrowserProfileFinder({ platform: 'darwin', homeDirectory: home, environment: {} })
        .otherProfiles([{ kind: 'chrome', extensionId: DESKTOP, installInstanceId: null }]);
      checkEqual(legacy.map((item) => item.profileDirectory).join(','), 'Profile 3',
        'with an attached build that cannot be placed, profiles holding that build are not called unconnected; the other build still is');

      const empty = createBrowserProfileFinder({ platform: 'darwin', homeDirectory: home, environment: {} });
      const nothingAttached = await empty.otherProfiles([]);
      checkEqual(nothingAttached.map((item) => `${item.profileDirectory}:${item.state}`).join(','), 'Profile 3:not_connected',
        'with nothing attached, the Web Store build is still recognised, and is simply not connected');
      await empty.placeOf(DESKTOP, WORK_ID);
      const afterSeen = await empty.otherProfiles([]);
      checkEqual(afterSeen.map((item) => `${item.browserName}/${item.profileDirectory}`).sort().join(','),
        'Brave/Default,Chrome/Default,Chrome/Profile 2,Chrome/Profile 3,Chrome/Profile 4',
        'a build this process has seen attached is still recognised in every profile once it has gone');
      check(afterSeen.every((item) => item.state === 'not_connected'), 'and with nothing attached, none is called a different build');
    }
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
