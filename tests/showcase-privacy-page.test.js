'use strict';

const assert = require('node:assert/strict');
const { existsSync, readFileSync, readdirSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '..');
const angular = 'showcase/angular';
const page = angular + '/src/app/pages/privacy';
const read = (file) => readFileSync(path.join(root, file), 'utf8');
const load = (file) => import(pathToFileURL(path.join(root, file)).href);
const html = read(page + '/privacy-page.component.html');
const component = read(page + '/privacy-page.component.ts');

function prose(markup) {
  return markup.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ').trim();
}

const elements = /<(p|h[2-4]|li|pre)\b[^>]*\si18n="@@([^"]+)"[^>]*>([\s\S]*?)<\/\1>/g;
const markup = new Map([...html.matchAll(elements)].map((m) => [m[2], m[3]]));
const live = new Map([...markup].map(([id, value]) => [id, prose(value)]));
const wholePage = prose(html.replace(/<!--[\s\S]*?-->/g, ''));

/** One line of the policy, by its message id without the leading "privacy.". */
function policy(id) {
  const value = live.get('privacy.' + id);
  assert.ok(value, 'Missing disclosure: ' + id);
  return value;
}
/** The names a line of the policy shows as code. */
const codes = (id) => [...markup.get('privacy.' + id).matchAll(/<code\b[^>]*>([\s\S]*?)<\/code>/g)].map((m) => prose(m[1]));
/** The lines whose message ids begin the same way, as one text. */
const lines = (prefix) => [...live].filter(([id]) => id.startsWith('privacy.' + prefix)).map(([, line]) => line).join(' ');

test('the policy has a summary, navigable topics and stable public bookmarks', () => {
  const rail = [...html.matchAll(/<h2\b[^>]*data-depth-anchor="(\d+)"/g)].map((m) => Number(m[1]));
  assert.deepEqual(rail, rail.map((_, index) => index));
  assert.ok(rail.length > 0);
  for (const id of ['telemetry-disclosure', 'telemetry-region', 'failure-diagnostics', 'erase-data', 'local-service',
    'vault', 'legal-posture', 'relay-non-persistence', 'free-trial', 'free-trial-records', 'safari', 'android',
    'android-voice', 'listen-to', 'assistant']) {
    assert.equal(html.split(' id="' + id + '"').length - 1, 1, id);
  }
  const wordCount = wholePage.split(/\s+/).length;
  // Since December 26, 2026 the policy goes topic by topic, in the wording of an older edition of
  // FSB's own: a sentence or two, then a line for each rule. It covers the Chrome extension, the
  // Safari app, the Android app and this website, so it is longer than the paragraphs before it.
  // Up to 3800 words until December 30, 2026, when listening to one voice came in with some 350.
  assert.ok(wordCount >= 800 && wordCount <= 4200, 'current policy length: ' + wordCount);
  assert.match(html, /class="privacy-callout"[^>]*>\s*<h2[^>]*>TL;DR<\/h2>\s*<p[^>]*i18n="@@privacy\.current\.overview"/);
  const overview = policy('current.overview');
  assert.match(overview, /on your own devices, as an extension in Chrome and Safari and as an app on Android/);
  assert.match(overview, /encrypted vault, API keys, memories and session history are stored there/);
  assert.match(overview, /never uploads your browsing history or saved session logs to its servers/);
  assert.match(overview, /provider or connected agent.*screenshots/);
  assert.match(overview, /Complimentary Credits, which are the default until you add a key, FSB’s server passes a task’s content to the provider and keeps none of it/);
  assert.match(overview, /usage statistics by default.*turn them off in the settings/);
});

test('the policy scrolls as one flat page, and no other page does', () => {
  const pages = angular + '/src/app/pages';
  const flat = readdirSync(path.join(root, pages), { recursive: true })
    .map(String)
    .filter((file) => file.endsWith('.html') && /<[a-z][^>]*\sdata-depth-flat\b/.test(read(pages + '/' + file)));
  assert.deepEqual(flat.map((file) => path.basename(file)), ['privacy-page.component.html']);
  assert.match(html, /<div class="fsb-depth" data-depth-stage data-depth-flat\b/);
  // The assistant's index, the folding logo and the rail count the page's three parts.
  assert.equal(html.split('class="fsb-depth-layer"').length - 1, 3);
});

test('the policy covers every product, and a line for one product begins with its name', () => {
  assert.match(policy('current.scope'), /browser extension, the Android app, the local MCP server.*this website/);
  assert.match(policy('current.scope'), /A line that starts with a product’s name applies only to that product/);
  assert.match(policy('current.scope.chrome'), /^Chrome: the extension\. It also runs in other Chromium browsers/);
  const safari = policy('current.scope.safari');
  assert.match(safari, /^Safari: a Mac app that contains the same extension/);
  assert.match(safari, /passes messages between the extension and the local MCP server.*opens the microphone for voice input/);
  assert.match(safari, /app itself collects nothing and, in this version, reads no files on your Mac/);
  assert.match(policy('current.scope.android'), /^Android: FSB for Android.*accessibility service to turn the screen into text/);
  assert.match(policy('current.scope.service'), /^Local MCP server: an optional program on your computer.*MCP client such as Claude Code, Codex, or Cursor/);
  const android = [...live].filter(([id]) => id.startsWith('privacy.android.'));
  assert.ok(android.length > 0);
  for (const [id, line] of android) assert.match(line, /^Android: /, id);
});

test('the policy names every permission the products ask for, and what Safari leaves out', async () => {
  const manifest = JSON.parse(read('extension/manifest.json'));
  const asked = [...manifest.permissions, ...manifest.optional_permissions, ...manifest.host_permissions];
  const named = ['pages', 'automation', 'storage', 'helpers', 'extras'].flatMap((line) => codes('current.permissions.' + line));
  assert.deepEqual(named.sort(), [...asked].sort());
  const { transformManifest } = await load('scripts/build-safari.mjs');
  const safari = transformManifest(manifest);
  const kept = new Set([...safari.permissions, ...(safari.optional_permissions ?? []), ...safari.host_permissions]);
  assert.deepEqual(codes('current.permissions.safari').sort(), asked.filter((name) => !kept.has(name)).sort());

  // A new permission of the Android app needs its words in the policy, and here.
  const words = {
    INTERNET: 'the network', ACCESS_NETWORK_STATE: 'the network', CHANGE_NETWORK_STATE: 'the network',
    REQUEST_INSTALL_PACKAGES: 'installing FSB’s own updates', UPDATE_PACKAGES_WITHOUT_USER_ACTION: 'installing FSB’s own updates',
    QUERY_ADVANCED_PROTECTION_MODE: 'Android’s Advanced Protection', CAMERA: 'the camera', RECORD_AUDIO: 'the microphone',
    USE_BIOMETRIC: 'your fingerprint', POST_NOTIFICATIONS: 'notifications',
  };
  const app = read('android/app/src/main/AndroidManifest.xml');
  const line = policy('android.permissions');
  assert.match(app, /android\.permission\.BIND_ACCESSIBILITY_SERVICE/);
  assert.match(line, /^Android: the accessibility service/);
  assert.match(line, /can also list your other apps/);
  for (const [, permission] of app.matchAll(/<uses-permission\b[^>]*android:name="(?:android\.permission\.)?([^"]+)"/g)) {
    if (permission.startsWith('FOREGROUND_SERVICE')) continue; // keeps the app running, and reaches nothing
    assert.ok(words[permission] && line.includes(words[permission]), 'The policy does not name ' + permission);
  }
});

// What a policy says of days and amounts goes stale without anybody noticing. These are read from the code.
test('the figures in the policy are the ones the code applies', () => {
  const word = { 1: 'a second', 5: 'five', 7: 'seven' };
  const savedNumbers = { 'current.listen.me': (size) => 'keeps ' + size + ' numbers that tell your voice from others' };
  const savedCipher = { 'current.listen.me': (bits) => 'encrypted on your device with AES-' + bits };
  const savedSeconds = { 'current.listen.me': (seconds) => 'has heard ' + seconds + ' seconds of your voice' };
  const shortSound = { 'current.listen.sent': (seconds) => 'any sound of under ' + word[seconds] + ' while a task runs or may be about to start' };
  const figures = [
    ['showcase/server/src/trial/ledger.js', /const RETENTION_DAYS = (\d+);/, {
      'current.trialRecords': (days) => 'deletes them ' + days + ' days after that first request',
    }],
    ['showcase/server/src/telemetry/failure-diagnostics.js', /const RETENTION_DAYS = (\d+);/, {
      'failures.counts': (days) => 'daily counts for ' + days + ' days',
      'current.retention.failures': (days) => 'deleted after ' + days + ' days',
    }],
    ['showcase/server/src/telemetry/housekeeper.js', /const SEVEN_DAYS_MS = (\d+) \* 24 \* 60 \* 60 \* 1000;/, {
      'current.retention.raw': (days) => 'expire after ' + days + ' days',
    }],
    ['showcase/server/src/telemetry/task-tokens.js', /SET minute=NULL WHERE minute < \?'\)\.run\(now - (\d+) \* DAY\)/, {
      'current.retention.tasks': (days) => 'lose their exact time after ' + days + ' days',
    }],
    ['showcase/server/src/telemetry/housekeeper.js', /const REGION_K_FLOOR = (\d+);/, {
      'current.region.public': (least) => 'at least ' + word[least] + ' installations',
    }],
    ['extension/utils/automation-logger.js', /const SESSION_HISTORY_CAP_PER_MODE = (\d+);/, {
      'current.history.replay': (most) => 'up to ' + most + ' recent sessions of connected agents',
    }],
    ['extension/utils/automation-logger.js', /const SESSION_HISTORY_CAP_PER_MODE = (\d+);/, {
      'current.history.replay': (most) => 'its own ' + most + ' most recent sessions',
    }],
    ['extension/config/config.js', /key: 'fsbMcpSessionRetentionDays',[^}]* default: (\d+), min: (\d+), max: (\d+)/, {
      'current.history.replay': (days, least, most) => 'for ' + days + ' days by default, adjustable from ' + least + ' to ' + most + ' days',
    }],
    ['mcp/src/screenshot-store.ts', /const RETENTION_MS = (\d+) \* 24 \* 60 \* 60 \* 1000;/, {
      'current.history.screenshots': (days) => 'image files after ' + word[days] + ' days',
    }],
    ['extension/utils/audit-log.js', /var MAX_ENTRIES = (\d+);/, {
      'current.consent.audit': (most) => 'the last ' + most + ' calls',
    }],
    ['extension/utils/provider-keys.js', /const KEY_BYTES = (\d+);/, {
      'current.keys.extension': (bytes) => 'encrypts each key with AES-' + bytes * 8,
    }],
    ['android/app/src/main/java/com/fullselfbrowsing/phone/shell/PhoneSettings.kt', /val retentionDays: Int = (\d+),/, {
      'android.recordings': (days) => days + ' days by default',
    }],
    // The extension and the app save a voice alike, so each figure is read in both.
    ['extension/utils/voice-print-store.js', /const SIZE = (\d+);/, savedNumbers],
    ['android/app/src/main/java/com/fullselfbrowsing/phone/voice/SpeakerModel.kt', /const val SIZE = (\d+)/, savedNumbers],
    ['extension/utils/voice-print-store.js', /generateKey\(\{ name: 'AES-GCM', length: (\d+) \}, false,/, savedCipher],
    ['android/app/src/main/java/com/fullselfbrowsing/phone/autopilot/OpenRouterAccount.kt', /\.setKeySize\((\d+)\)/, savedCipher],
    ['extension/offscreen/voice-learner.js', /savedMs: (\d+)000,/, savedSeconds],
    ['android/app/src/main/java/com/fullselfbrowsing/phone/voice/VoiceLearner.kt', /const val SAVED_MS = (\d+)_000\b/, savedSeconds],
    ['extension/offscreen/voice-lock.js', /shortMs: (\d+)000,/, shortSound],
    ['android/app/src/main/java/com/fullselfbrowsing/phone/voice/VoiceLock.kt', /const val SHORT_MS = (\d+)_000\b/, shortSound],
  ];
  for (const [file, constant, sentences] of figures) {
    const found = read(file).match(constant);
    assert.ok(found, file + ' no longer has ' + constant);
    for (const [id, sentence] of Object.entries(sentences)) {
      const wanted = sentence(...found.slice(1));
      assert.ok(policy(id).includes(wanted), id + ' should say "' + wanted + '"');
    }
  }
});

test('failure diagnostics disclose scope, controls, retention and the hosting boundary', async () => {
  assert.match(policy('failures.counts'), /on by default.*upgrades with usage reporting enabled.*daily counts for 90 days/);
  assert.match(policy('failures.excluded'), /excludes the selector, page addresses, transcripts, tool inputs, raw errors and identifiers/);
  assert.match(policy('failures.off'), /Advanced Settings.*Settings on Android.*Turning off usage reporting also stops diagnostics/);
  assert.match(policy('failures.hosting'), /Fly\.io.*client IP addresses.*sampled troubleshooting traces for up to 60 days/);
  assert.match(html, /href="https:\/\/fly\.io\/legal\/security-questionnaire\/"/);
  // A release waits until the live page has two paragraphs the gate knows by their ids and their words.
  // The page is prerendered, so the template already shows whether the gate will find them.
  const { verifyFailureDiagnosticsRelease } = await load('scripts/verify-failure-diagnostics-release.mjs');
  await verifyFailureDiagnosticsRelease('http://test.invalid', async (url) => (url.pathname === '/privacy'
    ? new Response(html, { headers: { 'content-type': 'text/html' } })
    : Response.json({ error: 'invalid_failure_batch' }, { status: 400 })));
});

test('task data, the free trial, agents and the microphone name their recipients', () => {
  assert.match(policy('current.collection'), /text, links, form fields.*spreadsheet cells.*take screenshots, and act for you/);
  assert.match(policy('current.collection.route'), /goes to the AI provider or agent that runs the task/);
  assert.match(policy('current.collection.servers'), /servers store no page addresses, page contents or screenshots/);
  assert.match(policy('current.siteApi'), /website’s own API.*sends that site its usual sign-in cookies/);
  assert.match(policy('current.siteApi.servers'), /store no cookies, sign-in tokens, or request and response bodies/);

  // Only the user's own key reaches a hosted model directly. The free trial's route through FSB's
  // server, and what the server keeps for it, have their own lines.
  assert.match(policy('current.services.providers'), /your own key.*directly to the provider you select.*page text, cell values, screenshots/);
  assert.match(policy('current.services.local'), /LM Studio.*local/);
  const trial = policy('current.trial');
  assert.match(trial, /no saved key runs tasks on Complimentary Credits/);
  assert.match(trial, /without screenshots, to FSB’s server.*OpenRouter under FSB’s account/);
  assert.match(policy('current.trial.server'), /does not store or log your instructions, the context or the answers/);
  assert.match(policy('current.trial.providers'), /without your credits ID or IP address.*OpenRouter’s privacy policy governs/);
  assert.match(policy('current.trial.leave'), /select another provider in API Configuration/);
  assert.match(html, /<h3 id="free-trial"/);
  assert.match(markup.get('privacy.current.trial'), /href="https:\/\/openrouter\.ai\/privacy"/);
  const records = policy('current.trialRecords');
  assert.match(records, /hash of the random credits ID.*time of its first request.*cost of its use.*request counts/);
  assert.match(records, /monthly totals across all credits/);
  assert.match(policy('current.trial.network'), /count of new credits against a hash of the address salted daily, for two days.*never next to a credits ID/);

  assert.match(policy('current.agents'), /local MCP server connects FSB to an MCP client on your computer/);
  assert.match(policy('current.agents.results'), /tool results it requests.*page text and screenshots.*its model provider/);
  assert.match(policy('current.agents.delegate'), /^Chrome: .*delegate.*Claude Code or Grok Build.*vendor.*signed-in account/);
  assert.match(policy('current.agents.vendor'), /provider is responsible.*privacy policy.*enterprise agreement/);

  // Voice input names every route the sound can take, the free trial's among them.
  assert.match(policy('current.voice'), /microphone permission.*While the microphone is on.*transcription service.*card names that service/);
  assert.match(policy('current.voice.key'), /your own OpenRouter or OpenAI key, the audio goes directly to that service/);
  assert.match(policy('current.voice.trial'), /transcription uses Complimentary Credits.*through FSB’s server to OpenRouter.*does not store or log the audio or the words/);
  assert.match(policy('current.voice.mode'), /keeps listening.*each sentence it hears.*model at OpenRouter/);
  assert.match(policy('current.voice.chrome'), /^Chrome: .*browser dictation, Chrome sends the audio to Google/);
  assert.match(policy('current.voice.safari'), /^Safari: the Mac app opens your Mac’s microphone, hands the sound to the extension, and keeps no recording/);
  const phone = policy('android.voice');
  assert.match(phone, /off until you turn it on.*OpenRouter, straight from the phone with your own key/);
  assert.match(phone, /FSB’s server with Complimentary Credits, without pictures of the screen.*keeps no recording or transcript/);
});

test('listening to one voice: who is heard, what is kept of a voice, and what is still sent', () => {
  // Everyone is heard until the user chooses, in the browser and on the phone.
  const { listenTo } = require('../extension/utils/voice-print-store.js');
  assert.equal(listenTo({}), 'everyone');
  assert.match(read('android/app/src/main/java/com/fullselfbrowsing/phone/voice/LockedEar.kt'), /val DEFAULT = EVERYONE\b/);
  const listen = policy('current.listen');
  assert.match(listen, /^By default, FSB hears everyone near the microphone\./);
  // A build without the speaker model has no such setting, so the policy promises it to nobody.
  assert.match(listen, /Where the Chrome extension or the Android app has the Listen to setting/);
  assert.match(listen, /compares voices on your device, keeps neither the sound nor the words of the others, and sends nothing it learns about a voice/);
  assert.match(listen, /Safari and this website’s assistant do not have the setting\.$/);
  assert.match(policy('current.listen.starter'), /^Whoever starts: .*in memory only, and forgets it when it stops listening/);
  assert.match(policy('current.listen.me'), /^Only me: you read aloud.*Nothing you read is sent.*neither the sound nor the words/);
  assert.match(policy('current.listen.delete'), /delete your voice.*Your voice in the Control Panel.*Android app’s Settings/);

  // What it does not keep to itself, and what it is not.
  assert.match(policy('current.listen.sent'), /before it knows a voice is still sent.*another voice that it takes for the known one.*anyone can say “stop”/);
  assert.match(policy('current.listen.fails'), /Whoever starts sends what everyone says, and Only me sends nothing but those short sounds/);
  const filter = policy('current.listen.filter');
  assert.match(filter, /a filter, not proof of who speaks/);
  assert.match(filter, /Somebody else sometimes gets through, more often with Whoever starts than with Only me, and a recording of your voice can pass/);
  assert.match(policy('current.listen.agents'), /agent that works through FSB can neither read nor change this setting or your saved voice/);
  assert.match(policy('current.listen.chrome'), /^Chrome: .*same browser profile.*copied settings file, not a computer someone else controls/);
  assert.match(policy('current.listen.chrome'), /Anyone who uses the computer can turn the setting off/);
  assert.match(policy('current.listen.chrome'), /browser speech recognition no voices are compared, and Only me does not use it/);
  assert.match(policy('android.listen'), /^Android: the phone holds the key.*in no backup.*asks for your fingerprint or screen lock.*turning Only me off/);
  assert.match(policy('android.listen'), /While the phone plays sound, Whoever starts hears everyone/);
  assert.match(policy('android.permissions'), /your fingerprint for the vault and for a saved voice/);

  // "In no backup" holds for a cloud backup and for a move to a new phone, on every Android version.
  const store = read('android/app/src/main/java/com/fullselfbrowsing/phone/voice/VoiceLockStore.kt');
  const kept = '<exclude domain="sharedpref" path="' + store.match(/const val PREFS = "([^"]+)"/)[1] + '.xml" />';
  assert.equal(read('android/app/src/main/res/xml/backup_rules.xml').split(kept).length - 1, 1);
  const moved = read('android/app/src/main/res/xml/data_extraction_rules.xml');
  for (const route of ['cloud-backup', 'device-transfer']) {
    assert.ok(moved.match(new RegExp('<' + route + '\\b[\\s\\S]*?</' + route + '>'))[0].includes(kept), route);
  }
});

test('keys, memories, history and recordings: what is saved on the device, and how to clear it', () => {
  assert.match(policy('current.storage'), /stored on your device.*extension storage for Chrome and Safari.*private storage on Android.*does not back them up to a server/);
  // Until 1.1.0 the policy said that keys are encrypted while the extension saved them as readable
  // text. tests/provider-keys.test.js holds the encryption itself.
  assert.match(policy('current.keys'), /stay on your device and are sent only to the provider you chose/);
  assert.match(policy('current.keys.extension'), /^Chrome and Safari: .*before saving it.*same browser profile.*not a computer someone else controls/);
  assert.match(policy('android.key'), /encrypts your OpenRouter key with a key held by the phone/);
  assert.match(policy('current.keys.servers'), /servers never receive your keys/);

  assert.match(policy('current.memory'), /connected agent reports the end of a task.*short memory of it on your device/);
  assert.match(policy('current.memory.servers'), /sends no memories to its servers/);
  assert.match(policy('current.memory.clear'), /Control Panel, open Memory to review.*clear/);

  assert.match(policy('current.history'), /stores session history on your device.*page addresses, actions, and ordinary text you entered/);
  assert.match(policy('current.history.recordings'), /mask fields.*public images and stylesheets.*original sites/);
  assert.match(policy('current.history.agents'), /connected agent can request details and replay steps/);
  assert.match(policy('current.history.controls'), /delete a session and its page recording/);
  assert.match(policy('current.history.screenshots'), /screenshots to the client/);
});

test('the vault explains which values agents can see and where secret values go', () => {
  assert.match(policy('current.vault'), /logins, one-time-code keys and payment cards/);
  assert.match(policy('current.vault.file'), /encrypted KeePass file on your device.*AES-256.*PIN.*closing the browser locks it again/);
  assert.match(policy('current.vault.groups'), /which groups agents can use/);
  for (const field of ['title', 'site', 'username', 'group', 'one-time code', 'brand',
    'last four digits', 'cardholder name', 'expiry']) {
    assert.ok(policy('current.fills').includes(field), 'Missing agent-visible field: ' + field);
  }
  assert.match(policy('current.fills.values'), /passwords, one-time codes, full card numbers, and saved security codes directly into the destination page/);
  assert.match(policy('current.fills.values'), /site can read them.*never returns those values to the agent/);
  assert.match(policy('current.fills.rules'), /matching site.*In the browser, each card fill requires your approval.*HTTPS/);
  assert.match(policy('current.vaultDeletion'), /two recovery copies after two more saves.*reset erases/);
  assert.match(policy('android.vault'), /lock screen PIN.*off by default, and agents never see the PIN/);
});

test('the protections against hijacked pages, and the consent settings, say where they end', () => {
  assert.match(policy('current.injection'), /No AI resists every attempt/);
  assert.match(policy('current.injection.data'), /own Autopilot that text on a page is data.*A connected agent follows its own rules/);
  assert.match(policy('current.injection.uploads'), /refuses to upload.*key files, password databases and browser profiles/);
  assert.match(policy('current.consent'), /which sites FSB may call through their own API.*Off, Ask or Auto/);
  assert.match(policy('current.consent'), /do not cover ordinary reading, clicking and typing on a page/);
  assert.match(policy('current.consent.audit'), /excludes cookies, tokens, and request or response bodies/);
  // The phone waits for an approval until its owner turns on Bypass permissions, which starts off.
  const app = 'android/app/src/main/java/com/fullselfbrowsing/phone/shell/PhoneSettings.kt';
  assert.match(read(app), /val bypassPermissions: Boolean = false,/);
  assert.match(policy('android.injection'), /waits for your approval before the agent sends, buys, deletes or installs something, or fills a saved card\. It does not wait while Bypass permissions is on\.$/);
  assert.match(policy('android.consent'), /Bypass permissions is off by default\. While it is on, the agent acts without your approval, also in apps set to Ask, but apps set to Off stay blocked/);
  assert.match(policy('current.tracking'), /no third-party analytics, ad trackers, or cross-site fingerprinting/);
  assert.match(policy('current.tracking.sale'), /does not sell your data or use it for advertising/);
});

test('usage reports disclose the installation ID, coarse region, public totals, and erasure', () => {
  assert.match(policy('current.usage'), /by default.*random installation ID.*same installation/);
  for (const field of ['installation ID', 'event type', 'minute', 'client', 'model', 'Input and output token', 'active agents', 'task ID']) {
    assert.ok(lines('current.collected.').includes(field), 'Missing usage field: ' + field);
  }
  for (const field of ['browsing history', 'session logs', 'Page addresses, page contents', 'Prompts', 'responses',
    'screenshots', 'contact details', 'Passwords', 'API keys', 'payment details', 'Plaintext IP addresses']) {
    assert.ok(lines('current.excluded.').includes(field), 'Missing usage exclusion: ' + field);
  }
  assert.match(policy('current.region'), /IP address.*city, state or province, and country.*DB-IP/);
  assert.match(policy('current.region.kept'), /hash of the address salted daily.*discards the address/);
  assert.match(policy('current.retention.daily'), /daily totals for each installation.*approximate region.*indefinitely unless you request erasure/);
  assert.match(policy('current.retention.public'), /Public totals across installations are kept indefinitely/);
  assert.match(policy('current.optout'), /Control Panel.*Advanced Settings.*Send anonymous usage data/);
  assert.match(policy('current.erase'), /look up its ID and run the command below.*<your-uuid>/);
  assert.match(policy('current.erase.chrome'), /^Chrome: .*Chrome DevTools.*local storage.*fsbInstallUuid/);
  assert.match(policy('current.erase.safari'), /^Safari: .*Web Inspector on the Control Panel.*browser\.storage\.local\.get\('fsbInstallUuid'\)/);
  const command = [...live].find(([id]) => id.startsWith('PRIVACY_TELEMETRY_ERASE_CURL'))[1]
    .replace(/\{\{\s*'([{}])'\s*\}\}/g, '$1');
  assert.match(command, /^curl -X POST.*Content-Type: application\/json/);
  assert.deepEqual(JSON.parse(command.match(/-d '([^']+)'/)[1]), { install_uuid: '<your-uuid>' });
  assert.ok(command.endsWith('https://full-selfbrowsing.com/api/telemetry/forget'));
  const listing = read('store-assets/chrome-web-store/listing-copy.md');
  const pledge = listing.match(/^FSB's anonymous usage telemetry is used only[^\n]+/m)[0];
  assert.equal(live.get('PRIVACY_TELEMETRY_LIMITED_USE_TEXT'), pledge);
  assert.match(html, /routerLink="\/stats"/);
});

test('this website: the language cookie, players and maps, and what happens to a question for the assistant', () => {
  assert.match(policy('current.cookie'), /local storage.*first-party cookie.*fsb-locale.*one year/);
  assert.match(policy('current.site.embeds'), /YouTube’s player.*Stats page loads map data from GitHub.*receive your IP address/);
  assert.match(policy('assistant.what'), /your question, the last few messages of your chat, and the page and section you are on go to our server/);
  assert.match(policy('assistant.model'), /OpenRouter/);
  // It listens with the extension's own listener, whose five minutes these are.
  assert.match(read('extension/offscreen/voice-host.js'), /\bidleMs: 300000,/);
  assert.match(policy('assistant.voice'), /until you turn it off, leave the tab or say nothing for five minutes/);
  assert.match(policy('assistant.voice'), /recordings go through our server to OpenRouter.*neither keep them nor train on them/);
  assert.match(policy('assistant.keeps'), /do not store your questions, the recordings or its answers/);
  assert.match(policy('assistant.counts'), /questions and recordings per day.*deleted within three days/);
});

test('policy dates, contact, and the retired dashboard are current', () => {
  const date = live.get('privacy.header.updated').replace('Last updated: ', '');
  const iso = new Date(date + ' UTC').toISOString().slice(0, 10);
  assert.match(component, new RegExp("const PRIVACY_LAST_UPDATED = '" + iso + "'"));
  assert.match(component, /dateModified: PRIVACY_LAST_UPDATED/);
  const lastmod = JSON.parse(read(angular + '/scripts/sitemap-lastmod.json'))['/privacy'].lastmod;
  assert.ok(lastmod >= iso, 'The sitemap predates the current policy');
  assert.match(html, /href="https:\/\/github\.com\/fullselfbrowsing\/FSB\/issues"/);
  // The server still answers installs up to v0.9.95 (showcase/server/src/ws/legacy-relay-sink.js).
  assert.match(policy('current.legacyTitle'), /^Remote Dashboard and PhantomStream Live Preview$/);
  assert.match(policy('current.legacy'), /^Retired after v0\.9\.95\..*Older installs may still connect/);
  assert.match(policy('current.legacy'), /only answers their keepalive pings and discards everything else.*without storing it\.$/);
});

// The page shows the current policy only. The older editions were taken off it on December 26, 2026,
// with the fingerprints that pinned them here; they stay in this repository's git history.
test('the page shows no older edition of the policy', () => {
  assert.deepEqual(readdirSync(path.join(root, page)).filter((name) => /archive|history/i.test(name)), []);
  assert.doesNotMatch(html, /policy history|<details\b|archive/i);
  assert.doesNotMatch(html, /href="privacy#/);
});

// The wording follows an older edition. What it said of things that work differently now must not come
// back with it.
test('claims the products have outgrown stay out', () => {
  const outgrown = {
    'a task on the free trial passes through FSB’s server': /entirely within your browser|no backend server/i,
    'the retired engine’s page markers and filters are gone': /PAGE_CONTENT|sanitiz|character limit/i,
    'session history outlasts its session': /(?:deleted|discarded|cleared) (?:when|after) (?:the|a|your) session/i,
    'Autopilot saves no memories': /Autopilot (?:saves|creates|stores)[^.]*memor/i,
    'Background Agents are gone': /background agents/i,
    'a model’s name is reported as it is': /model[^.]{0,60}(?:allowlist|from a fixed list)/i,
  };
  for (const [why, claim] of Object.entries(outgrown)) assert.doesNotMatch(wholePage, claim, why);
});

/** What an XML or a message catalog shows. */
const shown = (value) => prose(value.replace(/&apos;|&#39;|\\'/g, "'").replace(/&quot;/g, '"'));
const appLabels = (folder) => new Map([...read('android/app/src/main/res/' + folder + '/strings.xml')
  .matchAll(/<string name="([^"]+)"[^>]*>([\s\S]*?)<\/string>/g)].map((m) => [m[1], shown(m[2])]));
const extensionLabels = (folder) => new Map(Object.entries(JSON.parse(read('extension/_locales/' + folder + '/messages.json')))
  .map(([key, { message }]) => [key, shown(message)]));

/** The pages and switches a step sends people to, by the keys of the labels the products show. */
const extensionSteps = {
  'current.optout': ['panel_22d4f6088b', 'panel_451d787c00'], // Advanced Settings, Send anonymous usage data
  'current.memory.clear': ['panel_c3963aedaa'], // Memory
  'current.consent': ['panel_38b6a17864'], // Consent & Audit
  'current.trial.leave': ['panel_8ad747d05c'], // API Configuration
  'current.listen': ['panel_listen_to'],
  'current.listen.starter': ['panel_listen_starter'],
  'current.listen.me': ['panel_listen_me'],
  'current.listen.delete': ['panel_your_voice'],
  'current.listen.fails': ['panel_listen_starter', 'panel_listen_me'],
  'current.listen.filter': ['panel_listen_starter', 'panel_listen_me'],
  'current.listen.chrome': ['panel_listen_me'],
};
const appSteps = {
  'android.stop': ['shell_tab_settings', 'settings_privacy_data', 'settings_usage_reports'],
  'android.erase': ['shell_tab_settings', 'settings_privacy_data'],
  'android.updates': ['updates_title'],
  'android.injection': ['settings_bypass'], // Bypass permissions
  'android.consent': ['settings_bypass'],
  // The lines for both products name the app's labels too, which have to be the Control Panel's.
  'current.listen': ['settings_listen_to'],
  'current.listen.starter': ['settings_listen_starter'],
  'current.listen.me': ['settings_listen_me'],
  'current.listen.delete': ['settings_your_voice'],
  'android.listen': ['settings_listen_me', 'settings_listen_starter'],
};
function assertSteps(messages, steps, labels) {
  for (const [id, keys] of Object.entries(steps)) {
    for (const key of keys) {
      assert.ok(labels.get(key), 'No label ' + key);
      const line = shown(messages.get('privacy.' + id));
      assert.ok(line.includes(labels.get(key)), id + ' does not name "' + labels.get(key) + '": ' + line);
    }
  }
}

/** The answer on Support that says what waits for an approval names the switch that lifts it. */
function assertFaq(answer, labels) {
  assert.ok(shown(answer).includes(labels.get('settings_bypass')), 'Support does not name "' + labels.get('settings_bypass') + '": ' + answer);
}

test('the steps name the pages and switches as the products show them', () => {
  assertSteps(live, extensionSteps, extensionLabels('en'));
  assertSteps(live, appSteps, appLabels('values'));
  const support = read(angular + '/src/app/pages/support/support-page.component.ts');
  assertFaq(support.match(/:@@support\.schema\.faq\.safety\.a:([^`]*)`/)[1], appLabels('values'));
});

const appFolders = { id: 'in', he: 'iw', 'pt-BR': 'pt-rBR', 'zh-CN': 'zh-rCN', 'zh-TW': 'zh-rTW' };
for (const locale of ['es', 'de', 'fr', 'nb', 'pt-BR', 'id', 'vi', 'ru', 'he', 'ar', 'ja', 'ko', 'zh-CN', 'zh-TW']) {
  test(locale + ' carries the current policy only and names the products’ own pages and switches', () => {
    const xlf = read(angular + '/src/locale/messages.' + locale + '.xlf');
    const targets = new Map([...xlf.matchAll(/<trans-unit id="([^"]+)"[^>]*>([\s\S]*?)<\/trans-unit>/g)]
      .map((m) => [m[1], m[2].match(/<target[^>]*>([\s\S]*?)<\/target>/)[1]]));
    assert.deepEqual([...targets.keys()].filter((id) => /^privacy\.(archive|section)\./.test(id)), []);
    // The statement on installs up to v0.9.95 came from the archived November 30 policy, less its last
    // sentence, which pointed at the text below it and named the version a second time.
    assert.equal(prose(targets.get('privacy.current.legacy')).split('v0.9.95').length, 2);
    // The site can carry a language before a released product does. Compare the names once both have it.
    const extensionFolder = locale.replace('-', '_');
    if (existsSync(path.join(root, 'extension/_locales', extensionFolder))) {
      assertSteps(targets, extensionSteps, extensionLabels(extensionFolder));
    }
    const appFolder = 'values-' + (appFolders[locale] ?? locale);
    if (existsSync(path.join(root, 'android/app/src/main/res', appFolder))) {
      assertSteps(targets, appSteps, appLabels(appFolder));
      assertFaq(targets.get('support.schema.faq.safety.a'), appLabels(appFolder));
    }
  });
}
