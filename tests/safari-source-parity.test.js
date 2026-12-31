/**
 * Anti-fork gate for the Safari build.
 *
 * FSB keeps ONE source tree. The Safari build is a transform of extension/,
 * not a copy that drifts. This test builds into a temp directory and asserts
 * that EVERY emitted file is byte-identical to its extension/ counterpart
 * except a tiny, explicitly enumerated allowlist.
 *
 * If someone "just tweaks" a file in the Safari output, or the build script
 * grows a quiet regex rewrite, this fails immediately.
 *
 * It also proves the background.js transform is ANCHOR-FREE: the original
 * source must survive as one contiguous substring, so the transform can never
 * mis-target one of background.js's byte-frozen regions.
 *
 * Run: node tests/safari-source-parity.test.js
 */

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { readWorkerSource, workerPartFiles } = require('./helpers/worker-source.js');

const ROOT = path.join(__dirname, '..');
const EXT = path.join(ROOT, 'extension');

// The ONLY files allowed to differ from extension/.
// Safari's mixed-case installation host needs normalization in the generated
// vault guard. Keep the Chrome source unchanged and audit this exception below.
const TRANSFORMED = ['manifest.json', 'background.js', 'vault/vault-service.js'];
// Files that exist only in the build output.
const GENERATED = ['BUILD-INFO.json'];

let passed = 0;
let failed = 0;
function passAssert(cond, msg) {
  if (cond) { passed++; console.log('  PASS:', msg); }
  else { failed++; console.error('  FAIL:', msg); }
}
function passAssertEqual(a, b, msg) { passAssert(a === b, msg + ' (got ' + JSON.stringify(a) + ')'); }

function walk(dir, base, out = []) {
  for (const name of fs.readdirSync(dir).sort()) {
    if (name === 'node_modules' || name.startsWith('.')) continue;
    const abs = path.join(dir, name);
    const rel = path.relative(base, abs).split(path.sep).join('/');
    if (fs.statSync(abs).isDirectory()) walk(abs, base, out);
    else out.push(rel);
  }
  return out;
}

function extensionResourcePaths(pbx) {
  const sectionStart = pbx.indexOf('/* Begin PBXResourcesBuildPhase section */');
  const sectionEnd = pbx.indexOf('/* End PBXResourcesBuildPhase section */');
  if (sectionStart < 0 || sectionEnd <= sectionStart) {
    throw new Error('PBXResourcesBuildPhase section not found');
  }

  const section = pbx.slice(sectionStart, sectionEnd);
  const phases = [...section.matchAll(
    /([0-9A-F]{24}) \/\* Resources \*\/ = \{([\s\S]*?)\n\t\t\};/g
  )];
  const extensionPhase = phases.find((match) => match[2].includes('background.js in Resources'));
  if (!extensionPhase) throw new Error('Safari extension Resources build phase not found');

  const buildFileIds = [...extensionPhase[2].matchAll(
    /([0-9A-F]{24}) \/\* .*? in Resources \*\//g
  )].map((match) => match[1]);
  const buildFileToRef = new Map([...pbx.matchAll(
    /([0-9A-F]{24}) \/\* .*? in Resources \*\/ = \{isa = PBXBuildFile; fileRef = ([0-9A-F]{24})/g
  )].map((match) => [match[1], match[2]]));
  const refToPath = new Map([...pbx.matchAll(
    /([0-9A-F]{24}) \/\* .*? \*\/ = \{isa = PBXFileReference; ([^}]*)\};/g
  )].map((match) => {
    const pathMatch = match[2].match(/\bpath = ("([^"]+)"|([^;]+));/);
    return [match[1], pathMatch ? (pathMatch[2] || pathMatch[3]).trim() : null];
  }));

  return buildFileIds.flatMap((buildFileId) => {
    const fileRef = buildFileToRef.get(buildFileId);
    const resourcePath = fileRef && refToPath.get(fileRef);
    // The privacy manifest comes from Shared/ and belongs to the bundle, not the web payload.
    if (resourcePath === 'PrivacyInfo.xcprivacy') return [];
    if (!resourcePath || !resourcePath.startsWith('Resources/')) {
      throw new Error(`could not resolve extension resource build file ${buildFileId}`);
    }
    return [resourcePath.slice('Resources/'.length)];
  });
}

// Apple's required-reason APIs by privacy manifest category, as calls in Swift. A category
// whose APIs the native code calls must be declared with a reason, and only those may be.
const REQUIRED_REASON_APIS = {
  NSPrivacyAccessedAPICategoryFileTimestamp:
    /\battributesOfItem\b|\.(creationDate|modificationDate|fileModificationDate)\b|\b(contentModificationDateKey|creationDateKey)\b|\bf?getattrlist(bulk|at)?\b|\b[fl]?stat(at)?\s*\(/,
  NSPrivacyAccessedAPICategorySystemBootTime: /\bsystemUptime\b|\bmach_absolute_time\b/,
  NSPrivacyAccessedAPICategoryDiskSpace:
    /\bvolume(Available|Total)Capacity|\bsystem(Free)?Size\b|\bf?statv?fs\s*\(/,
  NSPrivacyAccessedAPICategoryActiveKeyboards: /\bactiveInputModes\b/,
  NSPrivacyAccessedAPICategoryUserDefaults: /\b(NS)?UserDefaults\b/,
};

(async function run() {
  const mod = await import('../scripts/build-safari.mjs');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fsb-safari-parity-'));

  try {
    const res = mod.buildSafari({ out: tmp });
    // 385 files since extension/test-data and canvas-interceptor.js left.
    passAssert(res.files > 350, `build emitted ${res.files} files`);

    const builtFiles = walk(tmp, tmp);
    const srcFiles = walk(EXT, EXT).filter((f) => !f.endsWith('.map'));

    console.log('\n=== 1. every emitted file is byte-identical (except the allowlist) ===');
    const differing = [];
    const orphans = [];
    for (const rel of builtFiles) {
      if (GENERATED.includes(rel)) continue;
      const srcPath = path.join(EXT, rel);
      if (!fs.existsSync(srcPath)) { orphans.push(rel); continue; }
      if (TRANSFORMED.includes(rel)) continue;
      const a = fs.readFileSync(srcPath);
      const b = fs.readFileSync(path.join(tmp, rel));
      if (!a.equals(b)) differing.push(rel);
    }
    passAssertEqual(differing.length, 0,
      'no unexpected file differs' + (differing.length ? ' -- ' + differing.slice(0, 10).join(', ') : ''));
    passAssertEqual(orphans.length, 0,
      'no file exists only in the build output' + (orphans.length ? ' -- ' + orphans.join(', ') : ''));

    console.log('\n=== 2. exclusions are exactly what the build script declares ===');
    const info = JSON.parse(fs.readFileSync(path.join(tmp, 'BUILD-INFO.json'), 'utf8'));
    passAssertEqual(JSON.stringify(info.transformedFiles), JSON.stringify(TRANSFORMED),
      'BUILD-INFO declares every permitted transform');
    const sourceVault = fs.readFileSync(path.join(EXT, 'vault/vault-service.js'), 'utf8');
    await require('./helpers/safari-vault-checks')(tmp, mod.transformVaultService, sourceVault);
    passAssert(true, 'generated Safari vault: mixed-case sender, trust boundaries, setup, unlock, persistence and fill');
    passAssertEqual(fs.readFileSync(path.join(EXT, 'vault/vault-service.js'), 'utf8'), sourceVault,
      'building Safari leaves Chrome vault source byte-identical');
    const builtSet = new Set(builtFiles);
    const missing = srcFiles.filter((f) => !builtSet.has(f));
    const declared = new Set(info.excluded);
    const undeclared = missing.filter(
      (f) => ![...declared].some((ex) => f === ex || f.startsWith(ex + '/'))
    );
    passAssertEqual(undeclared.length, 0,
      'every omitted file is a declared exclusion' + (undeclared.length ? ' -- ' + undeclared.join(', ') : ''));
    for (const ex of info.excluded) {
      passAssert(!builtSet.has(ex), `excluded from build: ${ex}`);
    }
    // One file of an excluded folder ships after all: the host of voice input,
    // which Safari runs in its worker (decision 0063). Nothing else of the
    // folder does.
    passAssertEqual(JSON.stringify(info.keptFromExcluded), '["offscreen/voice-host.js"]', 'BUILD-INFO names the file kept from an excluded folder');
    passAssertEqual(JSON.stringify(builtFiles.filter((f) => f.startsWith('offscreen/'))), '["offscreen/voice-host.js"]',
      'of Chrome\'s offscreen folder only the voice host is in the payload');
    passAssertEqual(fs.readFileSync(path.join(tmp, 'offscreen', 'voice-host.js'), 'utf8'), fs.readFileSync(path.join(EXT, 'offscreen', 'voice-host.js'), 'utf8'),
      'and it ships as it is');

    console.log('\n=== 3. test fixtures and Chrome-only hosts are not shipped ===');
    passAssert(!builtFiles.some((f) => f.startsWith('test-data/')), 'the old test-data folder is gone from the payload');
    for (const omitted of ['content/panel-host.js', 'dist/offscreen/lattice-host.iife.js']) {
      passAssert(!builtSet.has(omitted), omitted + ' is absent from the Safari payload');
    }

    console.log('\n=== 5. background.js transform is ANCHOR-FREE ===');
    const srcBg = fs.readFileSync(path.join(EXT, 'background.js'), 'utf8');
    const outBg = fs.readFileSync(path.join(tmp, 'background.js'), 'utf8');
    const idx = outBg.indexOf(srcBg);
    passAssert(idx > 0, 'original background.js survives as one contiguous substring (pure prepend/append)');
    passAssert(outBg.slice(0, idx).includes('__FSB_FORCE_PLATFORM__'), 'preamble sets the platform flag');
    passAssert(outBg.slice(0, idx).includes('FsbPlatform.install()'), 'preamble calls install()');
    passAssertEqual(outBg.slice(idx + srcBg.length), '', 'no provider host starts after the worker');

    // The parts that background.js loads from extension/background/ ship next to it.
    const parts = workerPartFiles();
    const changed = parts.filter((rel) => !builtSet.has(rel)
      || !fs.readFileSync(path.join(tmp, rel)).equals(fs.readFileSync(path.join(EXT, rel))));
    passAssert(parts.length > 0 && changed.length === 0,
      `each of the worker's ${parts.length} parts ships to Safari unchanged` + (changed.length ? ' -- ' + changed.join(', ') : ''));

    console.log('\n=== 6. Chrome pins are unaffected by the transform ===');
    // tests/autopilot-one-engine.test.js checks the same loads one by one.
    // 223 and 221 since the old provider stack left (its provider files, the
    // bridge and step emitter to the offscreen document, the memory extractor),
    // then one more of each for utils/run-attention.js (decision 0056), one
    // for the modules of voice input (utils/voice-session.js), and one for the
    // host of voice input, which only a browser without an offscreen document
    // loads into its worker (Safari, decision 0063). One more of each for the
    // request watch (utils/net-quiet.js, #223), and one each for the module
    // that encrypts the provider keys (utils/provider-keys.js) and the one that
    // closes the storage to page scripts (utils/page-settings-host.js, both
    // decision 0075). Three more of each for the verified app reads: the page
    // kit, the bound-read dispatcher and the local capability observer. Then one
    // of each for every part of the worker in extension/background/, which
    // background.js loads with a line of its own.
    // And one of each for the user's saved voice (utils/voice-print-store.js,
    // decision 0088).
    passAssertEqual((srcBg.match(/importScripts/g) || []).length, 241,
      'extension/background.js still has exactly 241 script-import mentions');
    passAssertEqual((srcBg.match(/importScripts\(/g) || []).length, 239,
      'extension/background.js still has exactly 239 script-import call sites');

    console.log('\n=== 7. adapter + native transport are INLINED, not script-imported ===');
    const adapter = fs.readFileSync(path.join(EXT, 'utils', 'platform-adapter.js'), 'utf8');
    passAssert(outBg.includes(adapter), 'adapter source is inlined verbatim into the Safari background.js');
    passAssertEqual(info.adapterSha256.length, 64, 'BUILD-INFO records the adapter sha256');
    const contentFilesAt = srcBg.indexOf('const CONTENT_SCRIPT_FILES = [');
    const contentFilesEnd = srcBg.indexOf('];', contentFilesAt);
    const contentFilesBlock = contentFilesAt >= 0 && contentFilesEnd > contentFilesAt
      ? srcBg.slice(contentFilesAt, contentFilesEnd)
      : '';
    passAssert(contentFilesBlock.length > 0, 'CONTENT_SCRIPT_FILES is present');
    passAssert(!contentFilesBlock.includes('utils/platform-adapter.js'),
      'platform adapter is not injected into content pages');

    const transport = fs.readFileSync(path.join(EXT, 'ws', 'mcp-native-transport.js'), 'utf8');
    passAssert(outBg.includes(transport), 'native transport is inlined verbatim');
    passAssertEqual(info.nativeTransportSha256.length, 64, 'BUILD-INFO records the transport sha256');

    const fileReader = fs.readFileSync(path.join(EXT, 'utils', 'native-file-reader.js'), 'utf8');
    passAssert(outBg.includes(fileReader), 'native file reader is inlined verbatim');
    passAssertEqual(info.nativeFileReaderSha256.length, 64, 'BUILD-INFO records the file-reader sha256');
    // executeUploadFile() resolves FsbNativeFileReader off the global. It lives
    // in a part of the worker, so this looks at the built worker with its parts
    // put back: the reader must precede the body.
    const wholeBg = outBg.replace(srcBg, () => readWorkerSource());
    const readerAt = wholeBg.indexOf('globalScope.FsbNativeFileReader = api');
    const bodyAt = wholeBg.indexOf('async function executeUploadFile');
    passAssert(readerAt > -1 && bodyAt > -1 && readerAt < bodyAt,
      'FsbNativeFileReader is defined BEFORE executeUploadFile');
    // _createSocket() resolves FsbNativeBridgeSocket off the global, so the
    // transport must be defined before background.js imports the bridge client.
    const defAt = outBg.indexOf('globalScope.FsbNativeBridgeSocket = FsbNativeBridgeSocket');
    const useAt = outBg.indexOf("importScripts('ws/mcp-bridge-client.js')");
    passAssert(defAt > -1 && useAt > -1 && defAt < useAt,
      'FsbNativeBridgeSocket is defined BEFORE ws/mcp-bridge-client.js is loaded');

    console.log('\n=== 7b. the autopilot: its modules are inlined, its provider host is loaded as the worker starts ===');
    // Chrome keeps the model calls and the microphone in its offscreen
    // document. Safari has none (decision 0063): the worker gets a pair of
    // ports to a host of its own, a watch over what keeps it loaded, and the
    // Mac's microphone through FSB's app.
    const preambleText = outBg.slice(0, idx);
    const INLINED = ['ws/mcp-native-transport.js', 'utils/native-file-reader.js', 'utils/native-mic.js', 'utils/port-pair.js', 'utils/worker-awake.js'];
    let inlinedAt = 0;
    for (const file of INLINED) {
      const at = preambleText.indexOf(fs.readFileSync(path.join(EXT, file), 'utf8'), inlinedAt);
      passAssert(at > inlinedAt, file + ' is inlined verbatim ahead of the worker, in its place in the order');
      inlinedAt = Math.max(at, inlinedAt);
    }
    passAssertEqual(JSON.stringify(Object.keys(info.inlinedModules)), JSON.stringify(INLINED), 'BUILD-INFO lists the inlined modules');
    passAssert(Object.values(info.inlinedModules).every((sha) => /^[0-9a-f]{64}$/.test(sha)), 'each with its sha256');
    // native-mic.js sends through the file reader's one way to the app.
    passAssert(preambleText.indexOf('globalScope.FsbNativeFileReader = api') < preambleText.indexOf('root.FsbNativeMic = api'),
      'FsbNativeFileReader is defined BEFORE FsbNativeMic, which sends through it');
    passAssertEqual(JSON.stringify(info.workerLoads), '["dist/offscreen/pi-host.js"]', 'BUILD-INFO lists the bundle the worker loads as it starts');
    const hostLoadAt = preambleText.indexOf('importScripts("dist/offscreen/pi-host.js")');
    passAssert(hostLoadAt > inlinedAt, 'the preamble loads the provider host after the modules, so before the loop asks for it');
    passAssertEqual((outBg.match(/importScripts\("dist\/offscreen\/pi-host\.js"\)/g) || []).length, 1, 'and loads it once');
    passAssert(builtSet.has('dist/offscreen/pi-host.js') && builtSet.has('dist/pi/agent.js'), 'both pi bundles are in the payload');
    for (const file of ['ui/heads-up.html', 'ui/heads-up.js', 'ui/heads-up.css', 'content/heads-up.js', 'ai/agent-loop-pi.js']) {
      passAssert(builtSet.has(file), 'the payload has ' + file);
    }
    // Chrome never gets any of it: its worker and its pages load none of these files.
    passAssert(!/importScripts\([^)]*(native-mic|port-pair|worker-awake|offscreen\/pi-host)/.test(srcBg),
      'extension/background.js script-imports none of the Safari-only modules');
    passAssert(!/native-mic|port-pair|worker-awake/.test(contentFilesBlock), 'and none is injected into content pages');
    passAssert(/<script src="\.\.\/dist\/offscreen\/pi-host\.js"><\/script>/.test(fs.readFileSync(path.join(EXT, 'offscreen', 'lattice-host.html'), 'utf8')),
      'Chrome still loads the provider host in its offscreen document');

    console.log('\n=== 7c. voice input: the worker loads the host where the microphone is not the browser\'s ===');
    // The shared worker loads it by itself, after the words it needs as it
    // loads, and only where FSB's Mac app is the microphone. Chrome keeps it
    // in the offscreen document.
    const hostLoad = "if (globalThis.FsbPlatform?.caps?.micHost === 'native') {\n  try { importScripts('offscreen/voice-host.js'); }";
    const wordsLoad = "importScripts('utils/fsb-trial.js', 'utils/voice-models.js', 'utils/voice-transcribe.js', 'utils/voice-session.js');";
    passAssert(srcBg.indexOf(hostLoad) > srcBg.indexOf(wordsLoad) && srcBg.indexOf(wordsLoad) > 0,
      'the worker loads offscreen/voice-host.js behind the capability, after utils/voice-transcribe.js');
    passAssertEqual((outBg.match(/importScripts\('offscreen\/voice-host\.js'\)/g) || []).length, 1, 'once');
    passAssert(!/importScripts\([^)]*voice-host/.test(preambleText), 'and the preamble does not, where the words are not loaded yet');
    passAssert(/<script src="voice-host\.js"><\/script>/.test(fs.readFileSync(path.join(EXT, 'offscreen', 'lattice-host.html'), 'utf8')),
      'Chrome still loads the voice host in its offscreen document');
    const adapterText = fs.readFileSync(path.join(EXT, 'utils', 'platform-adapter.js'), 'utf8');
    passAssert(/micHost: isChrome \? 'offscreen' : 'native',/.test(adapterText), 'which the capability names for each browser');

    console.log('\n=== 8. the Xcode project does NOT duplicate the extension ===');
    // `safari-web-extension-converter --copy-resources` copies all ~30MB / 518
    // files into the tracked Xcode project. That is a second source tree that
    // goes stale immediately, so it is replaced by a symlink to build/safari.
    // Re-running the converter would silently reintroduce the copy.
    const resPath = path.join(ROOT, 'safari', 'FSB', 'FSB Extension', 'Resources');
    if (fs.existsSync(resPath)) {
      const st = fs.lstatSync(resPath);
      passAssert(st.isSymbolicLink(),
        'safari/FSB/FSB Extension/Resources is a SYMLINK, not a duplicated tree');
      if (st.isSymbolicLink()) {
        passAssertEqual(fs.readlinkSync(resPath), '../../../build/safari',
          'symlink points at the generated payload');
      }
    } else {
      passAssert(true, 'Xcode project not scaffolded yet (skipped)');
    }

    console.log('\n=== 8b. Xcode resource phase matches the generated payload ===');
    const resourceProjectPath = path.join(ROOT, 'safari', 'FSB', 'FSB.xcodeproj', 'project.pbxproj');
    if (fs.existsSync(resourceProjectPath)) {
      const pbxResources = extensionResourcePaths(fs.readFileSync(resourceProjectPath, 'utf8'));
      const generatedTopLevel = [...new Set(builtFiles.map((rel) => rel.split('/')[0]))].sort();
      const xcodeTopLevel = [...new Set(pbxResources)].sort();
      const missingFromXcode = generatedTopLevel.filter((name) => !xcodeTopLevel.includes(name));
      const extraInXcode = xcodeTopLevel.filter((name) => !generatedTopLevel.includes(name));
      passAssertEqual(pbxResources.length, xcodeTopLevel.length,
        'extension Resources phase has no duplicate top-level entries');
      passAssertEqual(missingFromXcode.length, 0,
        'every generated top-level entry is in the extension Resources phase' +
        (missingFromXcode.length ? ` -- missing: ${missingFromXcode.join(', ')}` : ''));
      passAssertEqual(extraInXcode.length, 0,
        'extension Resources phase has no entries absent from the generated payload' +
        (extraInXcode.length ? ` -- extra: ${extraInXcode.join(', ')}` : ''));
    } else {
      passAssert(true, 'project.pbxproj not present (resource parity skipped)');
    }

    console.log('\n=== 9. native host invariants (no Swift test target reaches these) ===');
    // Host->extension chunking is the one direction with no JS-side coverage:
    // ws/mcp-native-transport.js can reassemble chunks, but only if the
    // coordinator actually emits them. Two halves have to hold together --
    // nextOutbound() chunks an oversized HEAD, and drainBatch() refuses to
    // append a later oversized frame into a batch. Pinning only the first half
    // is what let a frame that was not at the head ship whole, over Safari's
    // per-message ceiling.
    const coordPath = path.join(ROOT, 'safari', 'FSB', 'Shared', 'BridgeCoordinator.swift');
    if (fs.existsSync(coordPath)) {
      const coord = fs.readFileSync(coordPath, 'utf8');
      passAssert(coord.includes('NativeFraming.encode('),
        'BridgeCoordinator chunks oversized payloads via NativeFraming.encode');
      const discardAt = coord.indexOf('    private func discardSocket(reason: String)');
      const discardEnd = coord.indexOf('    /// Any inbound message proves', discardAt);
      const discardBlock = discardAt >= 0 && discardEnd > discardAt
        ? coord.slice(discardAt, discardEnd)
        : '';
      passAssert(discardBlock.includes('reassembly.removeAll()'),
        'discardSocket clears abandoned NativeFraming reassembly buffers');

      // nextOutbound() only inspects inbound.first, so drainBatch is the only
      // thing keeping a LATER oversized frame out of a batch.
      const drainAt = coord.indexOf('    private func drainBatch()');
      const drainEnd = coord.indexOf('\n    }', drainAt);
      // Strip comments first: the rationale for each half is spelled out in
      // prose right there, and a bare substring match would be satisfied by the
      // explanation alone even after the code it explains was deleted.
      const drainCode = (drainAt >= 0 && drainEnd > drainAt
        ? coord.slice(drainAt, drainEnd)
        : '').replace(/^\s*\/\/.*$/gm, '');
      passAssert(/maxFrameBytes/.test(drainCode),
        'drainBatch refuses to batch a frame past the per-message ceiling');
      passAssert(/!frames\.isEmpty/.test(drainCode),
        'the ceiling guard exempts the first frame so an oversized head still reaches the chunk path');

      // Nil-ing callbacks in discardSocket() cannot recall a block the old
      // session already queued, so each callback must check it is still the
      // current session before touching coordinator state.
      const sliceFn = (start, end) => {
        const a = coord.indexOf(start);
        const b = coord.indexOf(end, a);
        return (a >= 0 && b > a ? coord.slice(a, b) : '').replace(/^\s*\/\/.*$/gm, '');
      };
      const openCode = sliceFn('    func handleOpen(', '    // MARK: - extension -> server');
      passAssertEqual((openCode.match(/self\.socket === session/g) || []).length, 3,
        'onOpen/onText/onClosed each ignore a superseded session');

      // The cap has to hold while the linger runs, not just when it arms.
      const enqueueCode = sliceFn('    private func enqueueInbound(', '\n    }');
      passAssert(/enforceLingerCap\(\)/.test(enqueueCode),
        'enqueueInbound enforces the linger buffer cap on every frame');

      // The watchdog checks silence on `queue`. A queue.async hop before arming
      // the linger let a poll or open land in between, and the linger then
      // closed a live socket with no `closed` frame to tell the extension.
      const lingerCode = sliceFn('    private func portDisconnected()', '    /// Buffer overflow during the linger');
      passAssert(lingerCode.length > 0 && !/queue\.async/.test(lingerCode),
        'portDisconnected arms the linger in the same queue turn as the silence check');

      // Silence counts from when a held poll is answered, not from its arrival;
      // otherwise the 5s poll wait alone fills the 5s silence window.
      const pollCode = sliceFn('    func handlePoll(', '    private func enqueueInbound(');
      const flushCode = sliceFn('    private func flushToPoll()', '\n    }');
      const deliverCode = sliceFn('    private func deliver(', '\n    }');
      const retireCode = sliceFn('    private func retirePreviousPort()', '\n    }\n');
      passAssert(/self\.parkedPoll = nil\s+self\.lastContactAt = Date\(\)/.test(pollCode),
        'the poll timer stamps contact when it answers the held poll');
      passAssert(/lastContactAt = Date\(\)/.test(flushCode), 'flushToPoll stamps contact when it answers the held poll');
      passAssert(/lastContactAt = Date\(\)/.test(deliverCode), 'deliver stamps contact when it answers the held poll');
      passAssert(retireCode.length > 0 && !/lastContactAt/.test(retireCode),
        'retirePreviousPort does not stamp contact for a port that is going away');

      // A lost tail chunk never sends the next chunk that ingest() needs to
      // notice the stall, and the port keeps polling the whole time, so the
      // watchdog has to sweep reassembly BEFORE it bails out on a parked poll.
      const watchdogCode = sliceFn('    private func armWatchdog()', '    private func stopWatchdog()');
      const sweepAt = watchdogCode.indexOf('NativeFraming.expireStalled(');
      const pollGuardAt = watchdogCode.indexOf('guard self.parkedPoll == nil');
      passAssert(sweepAt >= 0 && pollGuardAt > sweepAt,
        'the watchdog expires stalled reassemblies ahead of its parked-poll guard');

      // Telling only the extension lets its reconnect adopt the still-open
      // socket, so the server never sees the loss and sits out its 30s timeout.
      const failCode = sliceFn('    private func failReassembly(', '\n    }');
      passAssert(/discardSocket\(/.test(failCode) && /deliver\(/.test(failCode),
        'a failed reassembly closes the MCP socket as well as telling the extension');
      const frameCode = sliceFn('    func handleFrame(', '    private func failReassembly(');
      passAssert(/case \.failed\(let reason\):\s*self\.failReassembly\(reason\)/.test(frameCode),
        'every ingest failure goes through failReassembly');

      // A server-side close nils the socket without discardSocket(); a new
      // socket must not inherit the old connection's buffers: half-built
      // messages its watchdog would expire, or the queued `closed` that would
      // be the new port's first poll reply.
      const openDiscardAt = openCode.indexOf('self.discardSocket(');
      const dialAt = openCode.indexOf('MCPSocketSession(url:');
      passAssert(openDiscardAt >= 0 && dialAt > openDiscardAt,
        'handleOpen discards the previous connection\'s state before dialing a new socket');
      passAssert(!/if self\.socket != nil \{ self\.discardSocket/.test(openCode),
        'and does so whether or not a socket is still attached');

      const framing = fs.readFileSync(
        path.join(ROOT, 'safari', 'FSB', 'Shared', 'NativeFraming.swift'), 'utf8'
      );
      const timeoutMatch = framing.match(/static let reassemblyTimeout: TimeInterval = (\d+)/);
      const reassemblyTimeout = timeoutMatch ? Number(timeoutMatch[1]) : NaN;
      passAssert(reassemblyTimeout > 0 && reassemblyTimeout <= 10,
        `reassemblyTimeout leaves room inside the server's 30s sendAndWait (got ${reassemblyTimeout}s)`);
      const ingestAt = framing.indexOf('static func ingest(');
      const ingestCode = (ingestAt >= 0
        ? framing.slice(ingestAt, framing.indexOf('static func expireStalled(', ingestAt))
        : '').replace(/^\s*\/\/.*$/gm, '');
      passAssert(/buf\.lastChunkAt = Date\(\)/.test(ingestCode),
        'every accepted chunk restarts the reassembly deadline');
    } else {
      passAssert(true, 'BridgeCoordinator.swift not present (skipped)');
    }

    // An app extension's bundle id must be prefixed by its containing app's.
    // The converter emits both, and a re-run can reintroduce a mismatched pair.
    const pbxPath = path.join(ROOT, 'safari', 'FSB', 'FSB.xcodeproj', 'project.pbxproj');
    if (fs.existsSync(pbxPath)) {
      const pbx = fs.readFileSync(pbxPath, 'utf8');
      const ids = [...pbx
        .matchAll(/PRODUCT_BUNDLE_IDENTIFIER = ([^;]+);/g)].map((m) => m[1].trim());
      const appId = ids.filter((id) => !id.endsWith('.Extension')).sort((a, b) => a.length - b.length)[0];
      passAssert(!!appId, 'project.pbxproj declares an app bundle id' + (appId ? ` (${appId})` : ''));
      const orphans = ids.filter((id) => id !== appId && !id.startsWith(appId + '.'));
      passAssertEqual(orphans.length, 0,
        'every extension bundle id is prefixed by the app id' +
        (orphans.length ? ` -- ${[...new Set(orphans)].join(', ')} vs ${appId}` : ''));

      const sharedDir = path.join(ROOT, 'safari', 'FSB', 'Shared');
      const sharedFiles = fs.readdirSync(sharedDir).filter((name) => name.endsWith('.swift'));
      for (const name of sharedFiles) {
        const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const memberships = (pbx.match(new RegExp(
          `/\\* ${escaped} in Sources \\*/ = \\{isa = PBXBuildFile`, 'g'
        )) || []).length;
        passAssertEqual(memberships, 2, `${name} belongs to both Xcode targets`);
      }
      passAssertEqual((pbx.match(/CODE_SIGN_ENTITLEMENTS = FSB\/FSB\.entitlements;/g) || []).length, 2,
        'app entitlements are wired in Debug and Release');
      passAssertEqual((pbx.match(/CODE_SIGN_ENTITLEMENTS = "FSB Extension\/FSB_Extension\.entitlements";/g) || []).length, 2,
        'extension entitlements are wired in Debug and Release');
      passAssertEqual((pbx.match(/MACOSX_DEPLOYMENT_TARGET = 14\.0;/g) || []).length, 2,
        'project Debug and Release both target macOS 14.0');
      passAssertEqual((pbx.match(/MACOSX_DEPLOYMENT_TARGET = 10\.14;/g) || []).length, 0,
        'targets do not retain the converter\'s stale macOS 10.14 override');
    } else {
      passAssert(true, 'project.pbxproj not present (skipped)');
    }

    const appEntitlements = fs.readFileSync(
      path.join(ROOT, 'safari', 'FSB', 'FSB', 'FSB.entitlements'), 'utf8'
    );
    const extensionEntitlements = fs.readFileSync(
      path.join(ROOT, 'safari', 'FSB', 'FSB Extension', 'FSB_Extension.entitlements'), 'utf8'
    );
    const appGroupPattern = /<key>com\.apple\.security\.application-groups<\/key>\s*<array>\s*<string>([^<]+)<\/string>/;
    const appGroup = (appEntitlements.match(appGroupPattern) || [])[1];
    const extensionGroup = (extensionEntitlements.match(appGroupPattern) || [])[1];
    passAssert(!!appGroup, 'app declares an application-groups entitlement');
    passAssertEqual(extensionGroup, appGroup, 'app and extension declare the same App Group');
    passAssert(appGroup && appGroup.startsWith('$(TeamIdentifierPrefix)'),
      'App Group includes the signing team prefix');

    // The microphone (voice input): the sandbox entitlement and the sentence
    // macOS shows when it asks, on BOTH targets. FSB's helper process listens
    // for the extension and the app listens for its own test, and a process
    // that opens the microphone without the usage text is killed by macOS.
    const audioKey = /<key>com\.apple\.security\.device\.audio-input<\/key>\s*<true\/>/;
    passAssert(audioKey.test(appEntitlements), 'app declares the audio-input entitlement');
    passAssert(audioKey.test(extensionEntitlements), 'extension declares the audio-input entitlement');
    const usageText = (file) => (fs.readFileSync(path.join(ROOT, 'safari', 'FSB', file), 'utf8')
      .match(/<key>NSMicrophoneUsageDescription<\/key>\s*<string>([^<]+)<\/string>/) || [])[1];
    const appUsage = usageText('FSB/Info.plist');
    passAssert(!!appUsage && appUsage.length > 40, 'app says why it wants the microphone');
    passAssertEqual(usageText('FSB Extension/Info.plist'), appUsage, 'and the extension says the same');
    const handler = fs.readFileSync(path.join(ROOT, 'safari', 'FSB', 'FSB Extension', 'SafariWebExtensionHandler.swift'), 'utf8');
    for (const type of ['micStatus', 'micStart', 'micPoll', 'micStop', 'micSettings']) {
      passAssert(handler.includes('case "' + type + '":'), 'the native handler answers ' + type);
    }
    const micCapture = fs.readFileSync(path.join(ROOT, 'safari', 'FSB', 'Shared', 'MicCapture.swift'), 'utf8');
    const micCode = micCapture.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    passAssert(/MicIdleRule/.test(micCode) && /reason: "idle"/.test(micCode),
      'MicCapture closes a microphone the worker stopped asking about');
    passAssert(!/FileManager|\.write\(to:|AVAudioFile|AVAssetWriter/.test(micCode),
      'MicCapture writes no sound to disk');

    // Security-scoped bookmarks need this key on BOTH targets: the app creates
    // them in GrantedRoots.addGrant, the extension resolves them. Without it
    // bookmarkData(options: .withSecurityScope) throws under App Sandbox, every
    // folder grant is silently dropped, and upload_file can only ever report
    // no_granted_folders. There is no Xcode build setting for it -- so nothing
    // but this assertion notices if a capabilities-UI round-trip drops it.
    const bookmarkKey = /<key>com\.apple\.security\.files\.bookmarks\.app-scope<\/key>\s*<true\/>/;
    passAssert(bookmarkKey.test(appEntitlements),
      'app declares the app-scoped bookmarks entitlement');
    passAssert(bookmarkKey.test(extensionEntitlements),
      'extension declares the app-scoped bookmarks entitlement');

    const grantedRoots = fs.readFileSync(
      path.join(ROOT, 'safari', 'FSB', 'Shared', 'GrantedRoots.swift'), 'utf8'
    );
    passAssert(grantedRoots.includes('SecTaskCopyValueForEntitlement') &&
      grantedRoots.includes('com.apple.security.application-groups'),
    'GrantedRoots resolves the runtime suite from the signed App Group entitlement');
    passAssert(!/appGroupId\s*=\s*"com\.fullselfbrowsing\.fsb"/.test(grantedRoots),
      'GrantedRoots does not reuse the container bundle id as its suite name');
    // Preferences are cached per process: a grant written through an App Group
    // UserDefaults suite stays invisible to a running extension until Safari
    // quits. The store must be a file in the group container.
    const grantedRootsCode = grantedRoots.replace(/^\s*\/\/.*$/gm, '');
    passAssert(!/UserDefaults\s*\(/.test(grantedRootsCode),
      'GrantedRoots does not persist grants through a per-process-cached UserDefaults suite');
    passAssert(/containerURL\(forSecurityApplicationGroupIdentifier:/.test(grantedRootsCode),
      'GrantedRoots stores grants in the shared App Group container');

    console.log('\n=== 10. privacy manifest ===');
    // Both binaries compile Shared/, so both bundles carry Shared/PrivacyInfo.xcprivacy. It
    // gives a reason for each required-reason API the Swift calls, and declares what the
    // extension's anonymous telemetry collects (utils/telemetry-collector.js: a random install
    // id, client and model names with token counts, and the city-level region the server
    // derives from the IP), so Xcode's privacy report matches the App Store privacy answers.
    const privacyPath = path.join(ROOT, 'safari', 'FSB', 'Shared', 'PrivacyInfo.xcprivacy');
    const privacy = fs.readFileSync(privacyPath, 'utf8');
    if (fs.existsSync(pbxPath)) {
      const pbx = fs.readFileSync(pbxPath, 'utf8');
      passAssertEqual((pbx.match(/\/\* PrivacyInfo\.xcprivacy in Resources \*\/ = \{isa = PBXBuildFile/g) || []).length, 2,
        'PrivacyInfo.xcprivacy is a resource of both Xcode targets');
    }
    if (process.platform === 'darwin') {
      const lint = require('child_process').spawnSync('plutil', ['-lint', privacyPath], { encoding: 'utf8' });
      passAssertEqual(lint.status, 0, 'plutil accepts PrivacyInfo.xcprivacy');
    }
    passAssert(/<key>NSPrivacyTracking<\/key>\s*<false\/>/.test(privacy), 'the manifest declares no tracking');

    const swiftDirs = ['Shared', 'FSB', 'FSB Extension'].map((dir) => path.join(ROOT, 'safari', 'FSB', dir));
    const swiftCode = swiftDirs
      .flatMap((dir) => fs.readdirSync(dir).filter((name) => name.endsWith('.swift')).map((name) => path.join(dir, name)))
      .map((file) => fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, ''))
      .join('\n');
    const declaredApis = new Map([...privacy.matchAll(
      /<key>NSPrivacyAccessedAPIType<\/key>\s*<string>([^<]+)<\/string>\s*<key>NSPrivacyAccessedAPITypeReasons<\/key>\s*<array>([\s\S]*?)<\/array>/g
    )].map((m) => [m[1], [...m[2].matchAll(/<string>([^<]+)<\/string>/g)].map((r) => r[1])]));
    const usedApis = Object.keys(REQUIRED_REASON_APIS).filter((category) => REQUIRED_REASON_APIS[category].test(swiftCode));
    passAssertEqual(JSON.stringify([...declaredApis.keys()].sort()), JSON.stringify(usedApis.sort()),
      'the manifest declares exactly the required-reason API categories the Swift calls');
    passAssertEqual(JSON.stringify(declaredApis.get('NSPrivacyAccessedAPICategoryFileTimestamp')), '["3B52.1"]',
      'file metadata is read only inside folders the user granted (reason 3B52.1)');

    const collected = [...privacy.matchAll(
      /<key>NSPrivacyCollectedDataType<\/key>\s*<string>([^<]+)<\/string>\s*<key>NSPrivacyCollectedDataTypeLinked<\/key>\s*<(true|false)\/>\s*<key>NSPrivacyCollectedDataTypeTracking<\/key>\s*<(true|false)\/>\s*<key>NSPrivacyCollectedDataTypePurposes<\/key>\s*<array>([\s\S]*?)<\/array>/g
    )].map((m) => ({ type: m[1], linked: m[2], tracking: m[3], purposes: [...m[4].matchAll(/<string>([^<]+)<\/string>/g)].map((p) => p[1]) }));
    passAssertEqual(JSON.stringify(collected.map((c) => c.type)), JSON.stringify([
      'NSPrivacyCollectedDataTypeDeviceID',
      'NSPrivacyCollectedDataTypeProductInteraction',
      'NSPrivacyCollectedDataTypeCoarseLocation',
    ]), 'the manifest declares the telemetry: install id, usage counts and coarse region');
    passAssert(collected.length === 3 && collected.every((c) => c.linked === 'false' && c.tracking === 'false'
      && c.purposes.length === 1 && c.purposes[0] === 'NSPrivacyCollectedDataTypePurposeAnalytics'),
    'each is analytics only, not linked to the user and not used for tracking');
    const telemetry = fs.readFileSync(path.join(ROOT, 'extension', 'utils', 'telemetry-collector.js'), 'utf8');
    passAssert(/install_uuid/.test(telemetry) && /active_agent_count/.test(telemetry),
      'the telemetry the manifest describes still sends an install id and usage counts');

    console.log('\n---');
    console.log('passed:', passed, 'failed:', failed);
    if (failed > 0) process.exit(1);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
})().catch((e) => { console.error('TEST HARNESS ERROR:', e); process.exit(1); });
