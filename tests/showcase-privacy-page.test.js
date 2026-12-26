'use strict';

const assert = require('node:assert/strict');
const { existsSync, readFileSync, readdirSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');
const angular = 'showcase/angular';
const page = angular + '/src/app/pages/privacy';
const read = (file) => readFileSync(path.join(root, file), 'utf8');
const html = read(page + '/privacy-page.component.html');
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
    assert.equal(html.split(' id="' + id + '"').length - 1, 1, id);
  }
  const wordCount = prose(html.replace(/<!--[\s\S]*?-->/g, '')).split(/\s+/).length;
  // Room for the diagnostics retention and hosting disclosure, for the Safari app and its erase steps,
  // and since December 25, 2026 for the Android app and the website's assistant. The same edition,
  // dated December 26 in the end, adds the free trial's route and records, the microphone in
  // Safari's app, and voice mode. Voice on the phone, and the statement on installs up to v0.9.95 that
  // stood in the archive until then, took it past 2250.
  assert.ok(wordCount >= 800 && wordCount <= 2350, 'current policy length: ' + wordCount);
  assert.match(html, /class="privacy-callout"[^>]*>\s*<h2[^>]*>TL;DR<\/h2>\s*<p[^>]*i18n="@@privacy\.current\.overview"/);
  assert.match(current('overview'), /encrypted vault stays in your browser/i);
  assert.match(current('overview'), /never uploads your browsing history or saved session logs to its servers/i);
  assert.match(current('overview'), /provider or connected agent.*screenshots/i);
  assert.match(current('overview'), /free trial, FSB’s server passes a task’s content to the provider and keeps none of it/);
  assert.match(current('overview'), /by default.*Advanced Settings/);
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
  // wording is gone. Since December 26 it covers the built-in Autopilot and the app's microphone.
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

test('policy dates, the language cookie, contact, and the retired dashboard are current', () => {
  const date = live.get('privacy.header.updated').replace('Last updated: ', '');
  const iso = new Date(date + ' UTC').toISOString().slice(0, 10);
  assert.match(component, new RegExp("const PRIVACY_LAST_UPDATED = '" + iso + "'"));
  assert.match(component, /dateModified: PRIVACY_LAST_UPDATED/);
  const lastmod = JSON.parse(read(angular + '/scripts/sitemap-lastmod.json'))['/privacy'].lastmod;
  assert.ok(lastmod >= iso, 'The sitemap predates the current policy');
  assert.match(current('cookie'), /local storage.*first-party cookie.*fsb-locale.*one year/);
  assert.match(html, /href="https:\/\/github\.com\/fullselfbrowsing\/FSB\/issues"/);
  // The server still answers installs up to v0.9.95 (showcase/server/src/ws/legacy-relay-sink.js).
  assert.match(current('legacyTitle'), /^Remote Dashboard and PhantomStream Live Preview$/);
  assert.match(current('legacy'), /^Retired after v0\.9\.95\..*Older installs may still connect/);
  assert.match(current('legacy'), /only answers their keepalive pings and discards everything else.*without storing it\.$/);
});

// The page shows the current policy only. The older editions were taken off it on December 26, 2026,
// with the fingerprints that pinned them here; they stay in this repository's git history.
test('the page shows no older edition of the policy', () => {
  assert.deepEqual(readdirSync(path.join(root, page)).filter((name) => /archive|history/i.test(name)), []);
  assert.doesNotMatch(html, /policy history|<details\b|archive/i);
  assert.doesNotMatch(html, /href="privacy#/);
});

for (const locale of ['es', 'de', 'fr', 'pt-BR', 'id', 'vi', 'ru', 'he', 'ar', 'ja', 'ko', 'zh-CN', 'zh-TW']) {
  test(locale + ' carries the current policy only and names the current opt-out switch', () => {
    const xlf = read(angular + '/src/locale/messages.' + locale + '.xlf');
    const targets = new Map([...xlf.matchAll(/<trans-unit id="([^"]+)"[^>]*>([\s\S]*?)<\/trans-unit>/g)]
      .map((m) => [m[1], m[2].match(/<target[^>]*>([\s\S]*?)<\/target>/)[1]]));
    assert.deepEqual([...targets.keys()].filter((id) => /^privacy\.(archive|section)\./.test(id)), []);
    // The statement on installs up to v0.9.95 came from the archived November 30 policy, less its last
    // sentence, which pointed at the text below it and named the version a second time.
    assert.equal(prose(targets.get('privacy.current.legacy')).split('v0.9.95').length, 2);
    // The site can carry a language before a released extension does. Compare the switch once both have it.
    const extensionCatalog = 'extension/_locales/' + locale.replace('-', '_') + '/messages.json';
    if (!existsSync(path.join(root, extensionCatalog))) return;
    const extension = JSON.parse(read(extensionCatalog));
    assert.ok(prose(targets.get('privacy.current.optout')).includes(extension.panel_451d787c00.message));
  });
}

test('the policy discloses the Android app and what happens to a question for the assistant', () => {
  assert.match(html, /<h2\b[^>]*id="android"/);
  assert.match(html, /<h3\b[^>]*id="assistant"/);
  assert.match(live.get('privacy.assistant.what'), /your question, the last few messages of your chat and the page you are on go to our server/);
  assert.match(live.get('privacy.assistant.what'), /OpenRouter/);
  assert.match(live.get('privacy.assistant.keeps'), /do not store your questions or its answers/);
  assert.match(live.get('privacy.assistant.keeps'), /deleted within three days/);
});
