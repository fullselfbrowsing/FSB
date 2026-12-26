'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { existsSync, readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');
const angular = 'showcase/angular';
const page = angular + '/src/app/pages/privacy';
const read = (file) => readFileSync(path.join(root, file), 'utf8');
const html = read(page + '/privacy-page.component.html');
const archive = read(page + '/privacy-history-archive.component.html');
const component = read(page + '/privacy-page.component.ts');

function prose(markup) {
  return markup.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ').trim();
}

function messages(markup) {
  const elements = /<(p|h[2-4]|li|pre)\b[^>]*\si18n="@@([^"]+)"[^>]*>([\s\S]*?)<\/\1>/g;
  return [...markup.matchAll(elements)].map((m) => [m[2], prose(m[3])]);
}

const live = new Map(messages(html));
function current(id) {
  const value = live.get('privacy.current.' + id);
  assert.ok(value, 'Missing current disclosure: ' + id);
  return value;
}

test('the short current policy has navigable sections and stable public bookmarks', () => {
  const rail = [...html.matchAll(/<h2\b[^>]*data-depth-anchor="(\d+)"/g)].map((m) => Number(m[1]));
  assert.deepEqual(rail, rail.map((_, index) => index));
  assert.ok(rail.length > 0);
  for (const id of ['telemetry-disclosure', 'telemetry-region', 'erase-data', 'local-service',
    'vault', 'legal-posture', 'relay-non-persistence', 'free-trial', 'free-trial-records']) {
    assert.equal((html + archive).split(' id="' + id + '"').length - 1, 1, id);
    assert.ok(html.includes(' id="' + id + '"'), id + ' should land on the current policy');
  }
  const history = html.match(/<h2\b[^>]*i18n="@@privacy\.current\.historyTitle"/);
  assert.ok(history);
  const body = html.slice(0, history.index);
  const wordCount = prose(body.replace(/<!--[\s\S]*?-->/g, '')).split(/\s+/).length;
  // Room for the diagnostics retention and hosting disclosure, for the Safari app and its erase steps,
  // and since December 25, 2026 for the Android app and the website's assistant. The same edition,
  // dated December 26 in the end, adds the free trial's route and records, the microphone in
  // Safari's app, and voice mode.
  assert.ok(wordCount >= 800 && wordCount <= 2250, 'current policy length: ' + wordCount);
  assert.match(html, /class="privacy-callout"[^>]*>\s*<h2[^>]*>TL;DR<\/h2>\s*<p[^>]*i18n="@@privacy\.current\.overview"/);
  assert.match(current('overview'), /encrypted vault stays in your browser/i);
  assert.match(current('overview'), /never uploads your browsing history or saved session logs to its servers/i);
  assert.match(current('overview'), /provider or connected agent.*screenshots/i);
  assert.match(current('overview'), /free trial, FSB’s server passes a task’s content to the provider and keeps none of it/);
  assert.match(current('overview'), /by default.*Advanced Settings/);
});

test('failure diagnostics disclose scope, controls, retention and the hosting boundary', () => {
  const counts = live.get('privacy.failures.counts');
  assert.match(counts, /on by default.*Advanced Settings.*usage reporting also stops diagnostics/);
  assert.match(counts, /daily counts for 90 days/);
  assert.match(counts, /excludes.*tool inputs.*raw errors and identifiers/);
  assert.match(live.get('privacy.failures.hosting'), /Fly\.io.*client IP addresses.*sampled troubleshooting traces for up to 60 days/);
  assert.match(html, /href="https:\/\/fly\.io\/legal\/security-questionnaire\/"/);
});

test('task data, memory, and microphone disclosures name the recipients', () => {
  assert.match(current('consent'), /website.*API.*sign-in cookies/);
  // Only the user's own key reaches a hosted model directly. The free trial's route through FSB's
  // server, and what the server keeps for it, have their own two paragraphs.
  assert.match(current('providers'), /your own key.*directly to the provider.*relevant excerpts from saved memories/);
  assert.match(current('providers'), /LM Studio.*local/);
  const trial = current('trial');
  assert.match(trial, /no saved key runs tasks on the FSB free trial/);
  assert.match(trial, /without screenshots, to FSB’s server.*OpenRouter under FSB’s account/);
  assert.match(trial, /does not store or log them/);
  assert.match(trial, /without your trial ID or IP address.*OpenRouter’s privacy policy governs/);
  assert.match(trial, /select another provider in API Configuration/);
  assert.match(html, /<p id="free-trial"[^>]*>[\s\S]*?href="https:\/\/openrouter\.ai\/privacy"[\s\S]*?<\/p>/);
  const records = current('trialRecords');
  assert.match(records, /hash of the random trial ID.*time of its first request.*cost of its use.*request counts/);
  assert.match(records, /monthly totals across all trials/);
  assert.match(records, /count of new trials against a hash of the address salted daily, for two days.*never next to a trial ID/);
  assert.match(records, /Failure diagnostics.*hosting provider.*sampled troubleshooting traces/);
  // The policy names the server's own retention.
  const kept = read('showcase/server/src/trial/ledger.js').match(/const RETENTION_DAYS = (\d+);/)[1];
  assert.ok(records.includes('deletes them ' + kept + ' days after that first request'));
  const agents = current('agents');
  assert.match(agents, /MCP client.*Claude Code.*Codex.*Cursor.*on your machine/);
  assert.match(agents, /tool results it requests.*its model provider/);
  assert.match(agents, /delegate.*Claude Code.*Grok Build.*vendor.*signed-in account/);
  assert.match(agents, /provider is responsible.*privacy policy.*enterprise agreement/i);
  // Since December 21 the Safari paragraph describes the shipped Mac app; the planned-extension
  // wording it replaced is pinned in the December 2 archive below. Since December 26 it covers the
  // built-in Autopilot and the app's microphone; the agent-only wording is in the December 21 archive.
  const safari = current('safari');
  assert.match(safari, /Safari, FSB comes as a Mac app that contains the extension.*covers both/);
  assert.match(safari, /built-in Autopilot, with your own key or the free trial, or through the agent you connect/);
  assert.match(safari, /MCP client starts the local service.*between the extension and that service on your Mac/);
  assert.match(safari, /opens your Mac’s microphone with your permission.*hands the sound to the extension/);
  assert.match(safari, /app itself collects nothing, keeps no recording of the sound.*reads no files on your Mac/);
  assert.match(safari, /coding agent and browser dictation.*Chrome extension/);
  // Since December 26 voice input names every route the sound can take, the free trial's among them.
  const voice = current('voice');
  assert.match(voice, /microphone permission.*While the microphone is on.*transcription service.*card names that service/);
  assert.match(voice, /your own OpenRouter or OpenAI key, the audio goes directly to that service/);
  assert.match(voice, /free trial transcribes.*through FSB’s server to OpenRouter.*does not store or log the audio or the words/);
  assert.match(voice, /browser dictation, Chrome may send audio to its speech service/);
  assert.match(voice, /Voice mode keeps listening.*each sentence it hears.*model at OpenRouter/);
  assert.match(current('storage'), /encrypts.*API keys.*provider.*memories.*clear/i);
});

test('the vault explains which values agents can see and where secret values go', () => {
  assert.match(current('vault'), /encrypts.*one-time-code keys.*in your browser.*AES-256/);
  assert.match(current('vault'), /PIN.*[cC]losing the browser locks it again.*groups/);
  const fills = current('fills');
  for (const field of ['title', 'site', 'username', 'group', 'one-time code', 'brand',
    'last four digits', 'cardholder name', 'expiry']) {
    assert.ok(fills.includes(field), 'Missing agent-visible field: ' + field);
  }
  assert.match(fills, /Passwords.*one-time codes.*card numbers.*security codes.*directly.*destination page/i);
  assert.match(fills, /site can read them.*never returns those values to the agent.*matching site/i);
  assert.match(fills, /Each card fill requires your approval.*HTTPS/);
  assert.match(current('vaultDeletion'), /two recovery copies.*two more saves.*reset erases/i);
});

test('retention distinguishes MCP replay, Autopilot history, and local screenshot files', () => {
  assert.match(current('recordings'), /browser stores session history.*connected agent can request details and replay steps/i);
  assert.match(current('recordings'), /mask fields.*public images and stylesheets.*original sites/);
  const replay = current('replay');
  assert.match(replay, /MCP.*50 recent sessions for 30 days.*1 to 365 days/);
  assert.match(replay, /Autopilot.*50 most recent sessions.*newer runs replace them/);
  assert.match(replay, /delete a session and its page recording/);
  assert.match(replay, /screenshots to the client.*image files after seven days/);
});

test('usage reports disclose the installation ID, coarse region, public totals, and erasure', () => {
  const usage = current('usage');
  assert.match(usage, /random installation ID.*same installation/i);
  const excluded = usage.match(/Engineering telemetry never includes ([^.]+)\./i)?.[1];
  const reported = usage.match(/Reports include ([^.]+)\./i)?.[1];
  assert.ok(excluded && reported, 'Distinguish the private content excluded from telemetry from the usage fields reported');
  for (const field of ['event type', 'minute', 'client', 'model', 'input', 'output', 'token', 'active agents']) {
    assert.ok(reported.includes(field), 'Missing usage field: ' + field);
  }
  for (const field of ['browsing history', 'session logs', 'page addresses or contents', 'prompts', 'responses',
    'screenshots', 'contact details', 'passwords', 'API keys', 'payment details']) {
    assert.ok(excluded.includes(field), 'Missing usage exclusion: ' + field);
  }
  assert.match(current('region'), /IP address.*city, state or province, and country.*DB-IP.*hash salted daily.*discards the address.*five installations/);
  assert.match(current('retention'), /Raw events expire after 7 days\./);
  assert.match(current('retention'), /daily totals for each installation.*approximate region.*indefinitely unless you request erasure/i);
  assert.match(current('retention'), /Public totals across installations are kept indefinitely/);
  assert.match(current('optout'), /Control Panel.*Advanced Settings.*Send anonymous usage data/);
  assert.match(current('erase'), /Chrome DevTools.*local storage.*fsbInstallUuid.*<your-uuid>/);
  assert.match(current('erase'), /In Safari.*Web Inspector on the Control Panel.*browser\.storage\.local\.get\('fsbInstallUuid'\).*<your-uuid>/);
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

test('policy dates, the language cookie, contact, and the retirement link are current', () => {
  const date = live.get('privacy.header.updated').replace('Last updated: ', '');
  const iso = new Date(date + ' UTC').toISOString().slice(0, 10);
  assert.match(component, new RegExp("const PRIVACY_LAST_UPDATED = '" + iso + "'"));
  assert.match(component, /dateModified: PRIVACY_LAST_UPDATED/);
  const lastmod = JSON.parse(read(angular + '/scripts/sitemap-lastmod.json'))['/privacy'].lastmod;
  assert.ok(lastmod >= iso, 'The sitemap predates the current policy');
  assert.match(current('cookie'), /local storage.*first-party cookie.*fsb-locale.*one year/);
  assert.match(html, /href="https:\/\/github\.com\/fullselfbrowsing\/FSB\/issues"/);
  const destination = html.match(/href="privacy#([^"]+)"/)[1];
  assert.ok(archive.includes('id="' + destination + '"'));
  assert.match(current('legacy'), /retired remote dashboard.*relay/);
});

function digest(entries) {
  return createHash('sha256').update(JSON.stringify(entries)).digest('hex');
}

// These fingerprints pin the November 30 policy and its translations. Keep its text in
// reading order for every language, independent of layout and rebased local links.
const november = archive.match(/<details\b[^>]*>\s*<summary i18n="@@privacy\.archive\.november30\.summary"[\s\S]*?<\/details>/)[0];
const snapshot = messages(november).filter(([id]) => id !== 'privacy.archive.november30.note');
const hashes = {
  es: '1026b1b1e75fa8bd2ef00ddc4664fb389f70f70b950322b074845ceed09aec90',
  de: 'e5d22ba39ac857a7ee9731e037da1c74fa5da17125ff272c4b3f7484ac7eebf4',
  fr: '03b6b6d054eb8020fce55ff3ae8f666302219dd6b1cd837dcc4e77620c7dab1b',
  'pt-BR': '2cf4d927f65e650a59cdb93b3e25417c03f21e033c076f626ed4b0521cb2ae17',
  id: '027dd7e4409492123e26fc73d189430dbf51742113772223760b918a2e3ff29c',
  vi: '21f8a8126a9ea829bc9130d6e63af7ec89a4f9c4d41f8c14e1c73b795d2a4674',
  ru: '2af21b34942ab74bc7b64f93ec4498889c55d2d51a07bcf3586c9dcc8b920a88',
  he: '3abdc8d3668d741bca294500792e54bbc1868221396f2bd9d64f3c5296481cd3',
  ar: '6d0419e6b17e9681d5324757b54bf3b6ca4a56ba63d6cdc1b52563cb7e713481',
  ja: 'aec9ba28d6676289e5fdf73f3b1d090b31286b7cf7bfc12375454d3efc7d6f99',
  ko: 'e9eb633a4a4e2e3da751e47c3fe9313a629e0524fd022d9aa4d2688b128f0a13',
  'zh-CN': '674dd17e5ded6770fc04a6728e6bc8d8e2689128f8d4e2093c4b994a351cbbce',
  'zh-TW': 'ee678cd98b6d16f6ae899dc014f6ad432f948fa7c3402d2a11e181447ed9c19a',
};

test('the complete November 30 policy is preserved ahead of the older editions', () => {
  assert.equal(digest(snapshot), '7740ae2e90302775d1b39b0afd971c5b91f5203bc5bead1de0ac8046392746c3');
  const versions = [...archive.matchAll(/i18n="@@privacy\.archive\.(\w+)\.summary"/g)].map((m) => m[1]);
  assert.equal(new Set(versions).size, versions.length);
  assert.deepEqual(versions.slice(versions.indexOf('november30')),
    ['november30', 'september29', 'september', 'august', 'july', 'march', 'february']);
  assert.match(november, /November 30, 2026.*?<\/summary>[\s\S]*?replaced on December 2, 2026/);
  assert.match(archive, /September 29, 2026, before the November 30, 2026 update/);
});

for (const [locale, expected] of Object.entries(hashes)) {
  test(locale + ' retains the published archive and names the current opt-out switch', () => {
    const xlf = read(angular + '/src/locale/messages.' + locale + '.xlf');
    const targets = new Map([...xlf.matchAll(/<trans-unit id="([^"]+)"[^>]*>([\s\S]*?)<\/trans-unit>/g)]
      .map((m) => [m[1], m[2].match(/<target[^>]*>([\s\S]*?)<\/target>/)[1]]));
    const translated = snapshot.map(([id]) => [id, targets.get(id)
      .replace(/<x\b[^>]*\bid="([^"]+)"[^>]*\/>/g, '{$1}').replace(/\s+/g, ' ').trim()]);
    assert.equal(digest(translated), expected);
    // The site can carry a language before a released extension does. Compare the switch once both have it.
    const extensionCatalog = 'extension/_locales/' + locale.replace('-', '_') + '/messages.json';
    if (!existsSync(path.join(root, extensionCatalog))) return;
    const extension = JSON.parse(read(extensionCatalog));
    assert.ok(prose(targets.get('privacy.current.optout')).includes(extension.panel_451d787c00.message));
  });
}

// These fingerprints pin the December 2 policy, archived on December 21 when the policy began to
// cover the Safari app, and its translations, which are the December 2 wording copied unchanged.
const december = archive.match(/<details\b[^>]*>\s*<summary i18n="@@privacy\.archive\.december2\.summary"[\s\S]*?<\/details>/)[0];
const decemberSnapshot = messages(december).filter(([id]) => id !== 'privacy.archive.december2.note');
const decemberHashes = {
  es: '1dcab1c351b5cb5dac17bb874586b72a577041e037696e5bf1fb4196de0dd158',
  de: 'f80a3a4a87aad441ab49db690210d9f0477f4ef35db7be7960831d99cd761433',
  fr: 'b6a3e800d1ed5811e5cc7839408ed2afb2f7069047a097d51832fabd421bae40',
  'pt-BR': '9d75ba498108421dd65d6aeb1f6c75571572cd044216d914b594e0fbbc5872bc',
  id: '212107434be805734ac50b0819047241a882fd7d1453bd61681881d73ed3d53c',
  vi: 'd85ec440c3d3a66dd7568e9aaa539c72202fb22693b2f82e08435bd5e0e8ae3a',
  ru: '96da10ffc604fe515fc5d9c07ddcb60daf5f4263820d18df9116dfbc417d46e3',
  he: 'fe492696b972ce42bb852cbd7a044d617da96103cb6c8a344cff5f8a0ecb9ec5',
  ar: '5935e33b69e035e44f61fc0ced72205b7ad9452fdf846aa3a7483b5d6bd0b83a',
  ja: '30b1caa27f2d53ae8ebd18420087e175b05c051a391862f92a28478d0abec57b',
  ko: '5b836a2c722ff08f7d21dca99cb1b75d814177f344fae057f81755a68a10b422',
  'zh-CN': 'b566e5fd67a344b8a714b70fde5cbb2393599c42c6c1b7b0eac0c11d48edfbcb',
  'zh-TW': '163ae54e30681910404f19ef4a54a331a9561665905bb7f65a375465de5463a2',
};

test('the policy discloses the Android app and what happens to a question for the assistant', () => {
  assert.match(html, /<h2\b[^>]*id="android"/);
  assert.match(html, /<h3\b[^>]*id="assistant"/);
  assert.match(live.get('privacy.assistant.what'), /your question, the last few messages of your chat and the page you are on go to our server/);
  assert.match(live.get('privacy.assistant.what'), /OpenRouter/);
  assert.match(live.get('privacy.assistant.keeps'), /do not store your questions or its answers/);
  assert.match(live.get('privacy.assistant.keeps'), /deleted within three days/);
});

test('the complete December 2 policy stays archived behind the December 21 one, with its own bookmarks', () => {
  assert.equal(digest(decemberSnapshot), 'deb089c10511442376a87441853914ad511e455e600b278a56f4bdb478a53a5d');
  const versions = [...archive.matchAll(/i18n="@@privacy\.archive\.(\w+)\.summary"/g)].map((m) => m[1]);
  assert.deepEqual(versions.slice(0, 3), ['december21', 'december2', 'november30']);
  assert.match(december, /December 2, 2026.*?<\/summary>[\s\S]*?replaced on December 21, 2026/);
  const archived = new Map(decemberSnapshot);
  assert.match(archived.get('privacy.archive.december2.safari'), /planned Safari extension at launch/);
  assert.doesNotMatch(archived.get('privacy.archive.december2.erase'), /Safari/);
  for (const [, id] of december.matchAll(/ id="([^"]+)"/g)) assert.match(id, /^december-2-/);
});

for (const [locale, expected] of Object.entries(decemberHashes)) {
  test(locale + ' retains the December 2 archive', () => {
    const xlf = read(angular + '/src/locale/messages.' + locale + '.xlf');
    const targets = new Map([...xlf.matchAll(/<trans-unit id="([^"]+)"[^>]*>([\s\S]*?)<\/trans-unit>/g)]
      .map((m) => [m[1], m[2].match(/<target[^>]*>([\s\S]*?)<\/target>/)[1]]));
    const translated = decemberSnapshot.map(([id]) => [id, targets.get(id)
      .replace(/<x\b[^>]*\bid="([^"]+)"[^>]*\/>/g, '{$1}').replace(/\s+/g, ' ').trim()]);
    assert.equal(digest(translated), expected);
  });
}

// The December 21 policy is the last one published before the free trial. Its archive keeps the
// wording this edition replaced, and its note carries this edition's date.
test('the December 21 archive keeps the wording from before the free trial', () => {
  const december21 = archive.match(/<details\b[^>]*>\s*<summary i18n="@@privacy\.archive\.december21\.summary"[\s\S]*?<\/details>/)[0];
  assert.match(december21, /December 21, 2026.*?<\/summary>[\s\S]*?replaced on December 26, 2026/);
  const archived = new Map(messages(december21));
  assert.match(archived.get('privacy.archive.december21.safari'), /every task through the agent you connect/);
  assert.match(archived.get('privacy.archive.december21.voice'), /OpenAI Whisper.*directly to OpenAI/);
  assert.doesNotMatch(archived.get('privacy.archive.december21.providers'), /your own key/);
  assert.doesNotMatch([...archived.values()].join(' '), /free trial/);
  for (const [, id] of december21.matchAll(/ id="([^"]+)"/g)) assert.match(id, /^december-21-/);
});
