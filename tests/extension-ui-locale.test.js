/**
 * Phase 66 — locale resolver, English fallback, and catalog gate.
 * Run: node tests/extension-ui-locale.test.js
 */
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const vm = require('vm');

const locale = require('../extension/utils/ui-locale.js');
const root = path.join(__dirname, '..');

let passed = 0;
let failed = 0;

function check(cond, msg) {
  if (cond) {
    passed++;
    console.log('  PASS:', msg);
  } else {
    failed++;
    console.error('  FAIL:', msg);
  }
}

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(path.join(root, file))).digest('hex');
}

function runGate(args) {
  return spawnSync(process.execPath, ['scripts/verify-extension-i18n.mjs', ...args], {
    cwd: root,
    encoding: 'utf8'
  });
}

const catalogs = {
  en: { locale_seed_greeting: 'FSB is ready', locale_seed_replay: 'Replay speed $SPEED$', locale_seed_brand: 'FSB' },
  de: { locale_seed_greeting: 'FSB ist bereit', locale_seed_replay: 'Wiedergabegeschwindigkeit $SPEED$', locale_seed_brand: 'FSB' },
  ja: { locale_seed_greeting: 'FSBの準備ができました', locale_seed_replay: '再生速度 $SPEED$' },
  es: { locale_seed_replay: 'Velocidad de repetición $SPEED$' },
  'zh-CN': { locale_seed_greeting: 'FSB 已就绪' }
};

for (const code of Object.keys(catalogs)) locale.setCatalog(code, catalogs[code]);

for (const [tag, code] of [
  ['pt', 'pt-BR'], ['pt-BR', 'pt-BR'], ['Pt_bR', 'pt-BR'], ['pt-PT', 'pt-BR'],
  ['id', 'id'], ['id-ID', 'id'], ['in', 'id'], ['in-ID', 'id'], ['ms-MY', 'en'],
  ['he', 'he'], ['he-IL', 'he'], ['iw', 'he'], ['iw-IL', 'he'], ['yi', 'en'],
  ['fr', 'fr'], ['fr-FR', 'fr'], ['fr-CA', 'fr'], ['fr-BE', 'fr'], ['fr_CH', 'fr'],
  ['ar', 'ar'], ['ar-EG', 'ar'], ['ar-SA', 'ar'], ['ar_AE', 'ar'], ['ar-MA', 'ar'], ['fa-IR', 'en'], ['ur', 'en'],
  ['nb', 'nb'], ['nb-NO', 'nb'], ['no', 'nb'], ['no-NO', 'nb'], ['nn', 'nb'], ['nn_NO', 'nb'], ['da-DK', 'en'], ['sv-SE', 'en'],
  ['vi', 'vi'], ['vi-VN', 'vi'], ['vi_VN', 'vi'], ['th-TH', 'en'],
]) {
  check(locale.resolveLocale(tag) === code, 'browser tag ' + tag + ' resolves to ' + code);
}
check(locale.folderFor('pt-BR') === 'pt_BR', 'Brazilian Portuguese folder is pt_BR');
check(locale.folderFor('id') === 'id', 'Indonesian folder is id');
check(locale.folderFor('he') === 'he', 'Hebrew folder is he');
check(locale.folderFor('fr') === 'fr' && locale.directionFor('fr') === 'ltr', 'French folder is fr, read left to right');
check(locale.directionFor('he') === 'rtl', 'Hebrew reads right to left');
check(locale.folderFor('ar') === 'ar' && locale.directionFor('ar') === 'rtl', 'Arabic folder is ar, read right to left');
check(locale.folderFor('vi') === 'vi' && locale.directionFor('vi') === 'ltr', 'Vietnamese folder is vi, read left to right');
check(locale.folderFor('nb') === 'nb' && locale.directionFor('nb') === 'ltr', 'Norwegian folder is nb, read left to right');
check(locale.PUBLIC_LOCALES.filter((code) => locale.directionFor(code) === 'rtl').join(',') === 'he,ar',
  'Hebrew and Arabic are the right-to-left languages');
check(locale.directionFor('constructor') === 'ltr' && locale.directionFor(undefined) === 'ltr',
  'an unknown code reads left to right');
check(locale.resolveLocale('de') === 'de', 'exact German tag');
check(locale.resolveLocale('de-AT') === 'de', 'German region falls back to de');
check(locale.resolveLocale('es-MX') === 'es', 'es-MX falls back to es');
check(locale.resolveLocale('zh-Hans') === 'zh-CN', 'zh-Hans maps to zh-CN');
check(locale.resolveLocale('zh-SG') === 'zh-CN', 'zh-SG maps to zh-CN');
check(locale.resolveLocale('zh') === 'zh-CN', 'bare zh maps to zh-CN');
check(locale.resolveLocale('zh-Hant') === 'zh-TW', 'zh-Hant maps to zh-TW');
check(locale.resolveLocale('zh-HK') === 'zh-TW', 'zh-HK maps to zh-TW');
check(locale.resolveLocale('zh_TW') === 'zh-TW', 'underscore zh_TW maps to zh-TW');
check(locale.resolveLocale('ja-JP') === 'ja', 'ja-JP falls back to ja');
check(locale.resolveLocale('it-IT') === 'en', 'unknown tag falls back to English');
check(locale.resolveLocale(null) === 'en', 'missing tag falls back to English');
check(locale.folderFor('zh-CN') === 'zh_CN', 'Simplified Chinese folder is zh_CN');
check(locale.folderFor('zh-TW') === 'zh_TW', 'Traditional Chinese folder is zh_TW');

locale.setOverride(null);
locale.setBrowserTag('de');
check(locale.t('locale_seed_greeting') === 'FSB ist bereit', 'browser German loads the German seed');
locale.setBrowserTag('it');
check(locale.t('locale_seed_greeting') === 'FSB is ready', 'unknown browser language loads English');

locale.setBrowserTag('en');
locale.setPreferredLanguages(['it-IT', 'de-DE', 'en']);
check(locale.t('locale_seed_greeting') === 'FSB ist bereit', "Chrome's language list picks German over an English UI");
locale.setOverride('ja');
check(locale.t('locale_seed_greeting') === 'FSBの準備ができました', 'stored ja overrides the automatic language');
locale.setOverride(null);
check(locale.t('locale_seed_greeting') === 'FSB ist bereit', "clearing the override returns to the language from Chrome's list");
locale.setPreferredLanguages(null);
check(locale.t('locale_seed_greeting') === 'FSB is ready', 'without a language list the browser UI language decides');

// The automatic language: the first entry in Chrome's preferred-languages list
// that has a catalog (English counts), region subtags pick the variant, and the
// time zone only settles a bare "zh". No match falls back to the UI language.
for (const [input, expected, label] of [
  [{ accept: ['ja', 'en'] }, 'ja', 'the first listed language wins'],
  [{ accept: ['en-US', 'ja'], ui: 'ja' }, 'en', 'English first stays English'],
  [{ accept: ['it', 'de'] }, 'de', 'an unsupported language is skipped'],
  [{ accept: ['it'], ui: 'ko' }, 'ko', 'no supported entry falls back to the UI language'],
  [{ accept: ['it'], ui: 'nl-NL' }, 'en', 'no supported entry or UI language falls back to English'],
  [{ accept: ['fr-CA', 'en'] }, 'fr', 'Canadian French picks the French catalog'],
  [{ accept: [], ui: 'de-AT' }, 'de', 'an empty list falls back to the UI language'],
  [{ accept: ['zh', 'zh-TW'] }, 'zh-TW', 'a bare zh takes its script from a later zh-TW'],
  [{ accept: ['zh', 'en', 'zh-HK'], timeZone: 'Asia/Shanghai' }, 'zh-TW', 'a later regional zh beats the time zone'],
  [{ accept: ['zh'], timeZone: 'Asia/Taipei' }, 'zh-TW', 'a bare zh in Taipei is Traditional'],
  [{ accept: ['zh'], timeZone: 'Asia/Hong_Kong' }, 'zh-TW', 'a bare zh in Hong Kong is Traditional'],
  [{ accept: ['zh'], timeZone: 'Asia/Shanghai' }, 'zh-CN', 'a bare zh in Shanghai is Simplified'],
  [{ accept: ['zh'] }, 'zh-CN', 'a bare zh with no time zone is Simplified'],
  [{ accept: ['zh-MO'] }, 'zh-TW', 'zh-MO is Traditional'],
  [{ accept: ['zh-Hans-HK'], timeZone: 'Asia/Hong_Kong' }, 'zh-CN', 'an explicit script beats the region and time zone'],
  [{ accept: ['pt-PT', 'id'] }, 'pt-BR', 'Portuguese preference uses the Brazilian catalog'],
  [{ accept: ['ms', 'in-ID', 'en'] }, 'id', 'an Indonesian alias is supported after an unsupported tag'],
  [{ accept: ['es-MX'] }, 'es', 'es-MX resolves to es'],
  [{ accept: ['ko_KR'] }, 'ko', 'underscore tags resolve'],
  [{ accept: ['ru-RU', 'en'] }, 'ru', 'ru-RU resolves to ru'],
  [{ accept: ['uk', 'en'] }, 'en', 'Ukrainian is not mapped to Russian'],
  [{ accept: ['be', 'kk'], ui: 'uk' }, 'en', 'Belarusian, Kazakh, and a Ukrainian UI are not mapped to Russian'],
  [{}, 'en', 'nothing known resolves to English']
]) {
  check(locale.resolveDefault(input) === expected, `resolveDefault: ${label}`);
}
check(locale.resolveDefault({ accept: ['constructor'], ui: 'toString' }) === 'en'
    && locale.resolveDefault({ accept: ['zh'], timeZone: 'constructor' }) === 'zh-CN',
  'resolveDefault ignores inherited object keys');
locale.setBrowserTag('en');
locale.setPreferredLanguages(['zh', 'en']);
locale.setTimeZone('Asia/Taipei');
check(locale.current() === 'zh-TW', 'the live time zone settles a bare zh as Traditional');
locale.setTimeZone('Asia/Shanghai');
check(locale.current() === 'zh-CN', 'the live time zone settles a bare zh as Simplified');
locale.setTimeZone(null);
locale.setPreferredLanguages(null);

locale.setOverride('ja');
check(locale.t('locale_seed_brand') === 'FSB', 'missing Japanese key shows English, not a blank string');
check(locale.t('locale_seed_replay', { SPEED: '2x' }) === '再生速度 2x', 'placeholder substitution follows the override');
locale.setOverride('es');
check(locale.t('locale_seed_greeting') === 'FSB is ready', 'empty Spanish greeting catalog falls back to English');

locale.setCatalog('es', { shell_ready: 'Listo', shell_owned_by: 'En uso por $LABEL$' });
locale.setOverride('es');
check(locale.text('shell_owned_by', 'Owned by Ada', { label: 'Ada' }) === 'En uso por Ada', 'text() applies the active catalog and substitutions');
check(locale.text('missing_shell_key', 'Fallback text') === 'Fallback text', 'text() returns the English fallback when the key is missing');
const exactNode = { setAttribute() {}, removeAttribute() {}, get firstChild() { return null; }, childNodes: [], textContent: '' };
locale.markExact(exactNode, 'Ready');
check(exactNode.textContent === 'Listo', 'markExact translates a known chrome string');
locale.markExact(exactNode, 'User typed this');
check(exactNode.textContent === 'User typed this', 'markExact leaves unknown text unchanged');
locale.setOverride(null);

const source = fs.readFileSync(path.join(root, 'extension/utils/ui-locale.js'), 'utf8');
check(!source.includes('fsb-locale'), 'resolver does not mention the website cookie name');
check(!source.includes('document.cookie'), 'resolver does not read document.cookie');

// Nothing in the service worker translates, so it does not load the module.
// Content scripts do, right before the overlay that uses it.
const background = fs.readFileSync(path.join(root, 'extension/background.js'), 'utf8');
check(!background.includes("importScripts('utils/ui-locale.js')"), 'the service worker does not load ui-locale.js');
const contentScriptOrder = /'utils\/ui-locale\.js',\s*'content\/visual-feedback\.js'/;
check(contentScriptOrder.test(background),
  'the content-script list injects ui-locale.js right before visual-feedback.js');

const manifest = JSON.parse(fs.readFileSync(path.join(root, 'extension/manifest.json'), 'utf8'));
check(manifest.default_locale === 'en', 'manifest default_locale is en');
check(manifest.name === '__MSG_ext_name__', 'manifest name is a message token');
check(manifest.description === '__MSG_ext_description__', 'manifest description is a message token');

const englishCatalog = JSON.parse(fs.readFileSync(path.join(root, 'extension/_locales/en/messages.json'), 'utf8'));
for (const [english, key] of Object.entries(locale.exact)) {
  check(englishCatalog[key] && englishCatalog[key].message === english, 'exact chrome key ' + key + ' matches the English catalog');
}

// Re-pinned for the settings tool's two additive message types
// (mcp:get-settings, mcp:set-setting), and again when the multi-browser hub
// (PR #178) added the message's hub-only `browser` field, the browser roster
// and refusal types, and its bridge options. Both changes are additive.
// Task accounting adds the client completion notification's bridge message.
// Re-pinned when the hub gained safariIdentifyTimeoutMs, an optional bridge
// option that gives Safari its own identify allowance. Also additive.
// Re-pinned when the hub began releasing a departed relay's agents (the
// relayAgentReleaseGraceMs and agentReleaseFlushDelayMs bridge options) and
// telling relays which Safari is asleep (the optional sleepingBrowsers field
// of relay welcome and state). Both additive.
// Re-pinned for Android phones: the browser kind 'android', the link a phone
// came in on, two bridge options and the phone listener kinds. All additive.
// Re-pinned when a phone on Wi-Fi may ask what this computer is called on the
// local network: the optional lanName bridge option, which reads that name.
// Also additive.
check(
  sha256('mcp/src/types.ts') === '25793092b818f0a863790e0469935a469d68089ae795f9051700b0900d4261bf',
  'mcp/src/types.ts is byte-stable'
);
// Rolled when AUTOPILOT_VAULT_TOOLS (autopilot's list_payment_methods and
// fill_payment_method) was added outside TOOL_REGISTRY, and again when their
// descriptions began to say that a closed side panel fails the call at once
// (vault_locked for a locked vault); the registry itself, and so its hash in
// the parity tests, did not change.
// Rolled again in 0.9.99 when the drag, client and task-outcome descriptions
// dropped CAPTCHA and retired visual-session wording; that moved the registry hash.
// The reserved site guide lookup now documents its empty response.
// Rolled after the Safari 1.0.0 device run: execute_js leads with reading and
// says what a strict CSP does in Chrome and Safari, click says which text
// match it takes, and list_tabs, switch_tab, close_tab and trigger describe
// orphanTabs and tab_id resolution. That moved the registry hash too.
// Rolled when the side panel went: list_payment_methods and fill_payment_method
// now ask in FSB's own bar on the page.
// Rolled when click's text match went from the last match on the page to the first in view.
// Rolled when AUTOPILOT_VAULT_TOOLS gained list_credentials and
// fill_credential for the built-in autopilot; the registry hash did not move.
// Rolled for #223: read_page takes scope, and the text many tools share is a
// few words (the rules moved to the MCP server's instructions).
// Rolled again for #223: navigate and open_tab take wait_until, and
// execute_js takes report.
// Rolled again for #223: get_page_snapshot takes format (the outline) and
// what the outline can be asked.
// Rolled when click's text match began to take a control before plain text and
// a whole label before part of one.
check(
  sha256('extension/ai/tool-definitions.js') === '019aea93cf8dae4c3fb505a0d961259a2ba18d9a0640e8cf026ac7cbed48957d',
  'extension/ai/tool-definitions.js is byte-stable'
);

const live = runGate([]);
check(live.status === 0, 'live seed catalog passes the gate');

const good = runGate(['--root', 'tests/fixtures/extension-i18n/good', '--locales', 'en:en,es:es']);
check(good.status === 0, 'good fixture passes');

for (const name of ['bad-missing', 'bad-empty', 'bad-placeholder', 'bad-undefined-placeholder', 'bad-copy', 'bad-literal']) {
  const result = runGate(['--root', `tests/fixtures/extension-i18n/${name}`, '--locales', 'en:en,es:es']);
  check(result.status === 1, `${name} fixture fails the gate`);
}

const autonyms = ['English', 'Español', 'Deutsch', 'Français', 'Norsk bokmål', 'Português (Brasil)', 'Bahasa Indonesia', 'Tiếng Việt', 'Русский', 'עברית', 'العربية', '日本語', '한국어', '简体中文', '繁體中文'];
check(JSON.stringify(locale.PUBLIC_LOCALES.map((code) => locale.NATIVE_LABELS[code])) === JSON.stringify(autonyms), 'language control uses the fifteen native autonyms');
locale.setBrowserTag('en');
locale.setPreferredLanguages(['ja-JP', 'en']);
locale.saveOverride('de');
check(locale.current() === 'de', 'choosing German applies without a browser restart');
locale.saveOverride('');
check(locale.current() === 'ja', "clearing the choice returns to the language from Chrome's list");
locale.setPreferredLanguages(null);

require('../extension/utils/copy-exact.js');
const copyMismatches = Object.entries(locale.exact).filter(([english, key]) => {
  return String(key).startsWith('copy_') && (!englishCatalog[key] || englishCatalog[key].message !== english);
});
check(copyMismatches.length === 0, 'copy exact map matches the English catalog');
const panelExact = JSON.parse(fs.readFileSync(path.join(root, 'extension/utils/panel-exact.js'), 'utf8').match(/var extra = (\{.*\});/)[1]);
const panelMismatches = Object.entries(panelExact).filter(([english, key]) => !englishCatalog[key] || englishCatalog[key].message !== english);
check(panelMismatches.length === 0, 'panel exact map matches the English catalog');
check(typeof locale.line === 'function', 'line translates a catalog template');
locale.setCatalog('de', { copy_probe: 'Vertrauen für $NAME$' });
locale.setOverride('de');
locale.registerExact({ 'Trust $NAME$ probe': 'copy_probe' });
check(locale.line('Trust $NAME$ probe', { name: 'Grok' }) === 'Vertrauen für Grok', 'line applies the active locale');
locale.setOverride(null);

check(locale.line('constructor') === 'constructor' && locale.line('constructor', { name: 'Ada' }) === 'constructor',
  'line ignores inherited object keys');
const protoNode = fakeNode({}, '');
locale.markExact(protoNode, 'toString');
check(protoNode.textContent === 'toString' && protoNode.getAttribute('data-i18n-live') === null,
  'markExact ignores inherited object keys');

const copyGate = spawnSync(process.execPath, ['scripts/verify-extension-copy.mjs'], { cwd: root, encoding: 'utf8' });
check(copyGate.status === 0, 'in-scope chrome is cataloged');
const badSentence = spawnSync(process.execPath, ['scripts/verify-extension-copy.mjs', '--file', 'tests/fixtures/extension-i18n/bad-sentence/ui.js'], { cwd: root, encoding: 'utf8' });
check(badSentence.status === 1, 'uncataloged chrome fixture fails');
check(String(badSentence.stderr).includes('This sentence is not cataloged.'), 'fixture reports the package-owned sentence');
check(String(badSentence.stderr).includes('ui.js:3: uncataloged chrome: This template sentence is not cataloged.'),
  'fixture reports a sentence inside a template expression on its own line');
check(String(badSentence.stderr).includes('$NAME$ sentence is not cataloged here.'), 'fixture reports a sentence that opens with a placeholder');
check(!String(badSentence.stderr).includes('User typed a secret sentence here.'), 'log sentences stay off the coverage gate');
const badUnwired = spawnSync(process.execPath, ['scripts/verify-extension-copy.mjs', '--file', 'tests/fixtures/extension-i18n/bad-unwired/page.html'], { cwd: root, encoding: 'utf8' });
check(badUnwired.status === 1, 'cataloged but unwired HTML text fails');
check(String(badUnwired.stderr).includes('page.html:1: unwired chrome'), 'fixture reports the unwired button label');
check(!/page\.html:[23]:/.test(String(badUnwired.stderr)), 'keyed and translate="no" text stay off the coverage gate');
// Text in markup that JS builds is never translated in place, and a quote or
// `//` inside a regex literal must not shift the scan.
const badMarkup = spawnSync(process.execPath, ['scripts/verify-extension-copy.mjs', '--file', 'tests/fixtures/extension-i18n/bad-markup/ui.js'], { cwd: root, encoding: 'utf8' });
const markupErrors = String(badMarkup.stderr);
check(badMarkup.status === 1, 'unwired markup fixture fails');
check(markupErrors.includes('ui.js:1: unwired chrome in markup (route through the locale helper): Markup sentence is not wired.'),
  'fixture reports markup text in a quoted string');
check(markupErrors.includes('ui.js:2: unwired chrome in markup (route through the locale helper): Sign Up Now'),
  'fixture reports a short label in template markup');
check(markupErrors.includes('ui.js:3: unwired chrome in markup (route through the locale helper): Close this panel'),
  'fixture reports a labelled attribute in template markup');
check(markupErrors.includes('ui.js:5: uncataloged chrome: This sentence follows a regex literal.'),
  'quotes and a trailing \\/\\/ inside a regex literal do not shift the scan');
check(!/ui\.js:(?:[4679]|10):/.test(markupErrors), 'wired, keyed, translate="no", brand, and logged markup stay off the gate');

// The gate only proves copy goes through a helper. Each English literal handed
// to an exact-map helper must also resolve to a key on its page.
function pageExactMap(files) {
  const sandbox = { module: undefined };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  for (const file of files) vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), sandbox);
  return sandbox.fsbUiLocale.exact;
}
const literal = "'((?:[^'\\\\]|\\\\.)*)'";
for (const [file, maps, helpers] of [
  ['extension/ui/options.js', ['extension/utils/panel-exact.js', 'extension/utils/copy-exact.js'], 'fsbUiLine|fsbUiHtml|fsbUiTitle']
]) {
  const exactMap = pageExactMap(['extension/utils/ui-locale.js', ...maps]);
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  const direct = new RegExp(`\\b(?:${helpers})\\(\\s*${literal}`, 'g');
  const ternary = new RegExp(`\\b(?:${helpers})\\([^'()\\n]*\\?\\s*${literal}\\s*:\\s*${literal}`, 'g');
  const english = [];
  for (const match of source.matchAll(direct)) english.push(match[1]);
  for (const match of source.matchAll(ternary)) english.push(match[1], match[2]);
  const unresolved = english.map((text) => text.replace(/\\'/g, "'")).filter((text) => !Object.prototype.hasOwnProperty.call(exactMap, text));
  check(english.length > 0 && unresolved.length === 0, `${file} copy helpers resolve to catalog keys${unresolved.length ? ': ' + unresolved.join(' | ') : ''}`);
}

// Status, toast, and delegation copy that reaches markExact() or a template
// through a variable. Each literal must still be in its file and resolve on
// that page.
const controlPanelMap = pageExactMap(['extension/utils/ui-locale.js', 'extension/utils/panel-exact.js', 'extension/utils/copy-exact.js']);
for (const [file, exactMap, texts] of [
  ['extension/ui/options.js', controlPanelMap, [
    'Model Required', 'Models Required', 'API Key Required', 'Connection Failed', 'Connection Error', 'Test failed',
    'Provide an API key before saving this provider', 'Load an available model from this provider before saving',
    'Changes discarded', 'Logs cleared', 'Session deleted', 'Access granted', 'Request denied', 'Memory deleted', 'Memories exported',
    '$NAME$ is no longer available for Autopilot. Select and save another provider before starting a new task.',
    '$NAME$ connection', 'FSB uses $NAME$\'s existing local sign-in. Test Connection sends one small no-tools validation request.',
    'FSB uses a separate private Grok profile. Connect SuperGrok with browser OAuth; no API key or model selection is used.',
    '$ACTIVE$ of $CAP$ active', 'Step $CURRENT$ of $TOTAL$', 'Load next 500 events',
    'Not connected', 'Sign-in failed', 'Sign-in cancelled', 'Connected with browser OAuth',
    'Sign-in status unavailable', 'Opening Grok sign-in...', 'Waiting for browser sign-in...',
    'No models match search', 'No models available',
    '$COUNT$ pending', '$NAME$ is not installed or is not on PATH.', '$NAME$ must be updated to a supported version.',
    '$NAME$ was found at a supported version, but its isolation or protocol profile could not be verified.',
    '$NAME$ could not start the required strict sandbox. Resolve the local sandbox environment problem and try again.',
    '$NAME$ is missing a capability required by FSB.',
    '$NAME$ capabilities have not been verified. Refresh provider status and check that the native helper is up to date.',
    '$NAME$ private configuration could not be verified.', '$NAME$ returned an incompatible protocol response.',
    '$NAME$ changed while it was being checked. Try again.', 'Sign in to $NAME$ locally, then try again.',
    'Connect SuperGrok to the private FSB Grok Build profile, then try again.',
    '$NAME$ did not respond within 60 seconds.', '$NAME$ connection test was cancelled.',
    '$NAME$ returned an invalid response.', '$NAME$ attempted to use tools during validation.',
    '$NAME$ could not complete the validation request.', '$NAME$ validation cleanup did not settle safely.',
    'Install the FSB native helper, then try again: $COMMAND$',
    'The FSB native helper is paired with a different extension. Reset pairing with: $COMMAND$. Then try again so FSB can pair this extension automatically.',
    'The local FSB service did not publish a usable session. Restart it and try again.',
    'The local FSB agent service could not be reached. Try again.',
    'Install the FSB native helper for this browser and extension, then try again.',
    'Select a supported agent provider.', 'Connection test failed'
  ]]
]) {
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  const missing = texts.filter((text) => !source.includes("'" + text.replace(/'/g, "\\'") + "'"));
  const unresolved = texts.filter((text) => !Object.prototype.hasOwnProperty.call(exactMap, text));
  check(missing.length === 0 && unresolved.length === 0,
    `${file} status and delegation copy resolves on its page${missing.length ? '; not in source: ' + missing.join(' | ') : ''}${unresolved.length ? '; unresolved: ' + unresolved.join(' | ') : ''}`);
}

// The Vault page (vault-page.js) keeps all its copy in one COPY table and
// writes it through fsbUiSet, so every entry must resolve on the control
// panel. Its substitutions are counts, dates and saved text, never FSB copy.
{
  const vaultPageSource = fs.readFileSync(path.join(root, 'extension/ui/vault-page.js'), 'utf8');
  const copyBlock = /const COPY = Object\.freeze\((\{[\s\S]*?\n  \})\);/.exec(vaultPageSource);
  const vaultCopy = copyBlock ? vm.runInNewContext('(' + copyBlock[1] + ')') : {};
  const vaultTexts = Object.values(vaultCopy);
  const unresolved = vaultTexts.filter((text) => !Object.prototype.hasOwnProperty.call(controlPanelMap, text));
  check(vaultTexts.length >= 90 && unresolved.length === 0,
    `extension/ui/vault-page.js copy resolves on the control panel${unresolved.length ? ': ' + unresolved.join(' | ') : ''}`);
  const loose = [...vaultPageSource.matchAll(/\b(?:say|showCopyError|toast|sayAttr)\([^)\n]*?(['"])([A-Z][^'"\n]{3,})\1/g)].map((m) => m[2]);
  check(loose.length === 0, `extension/ui/vault-page.js writes copy only from COPY${loose.length ? ': ' + loose.join(' | ') : ''}`);
  const es = JSON.parse(fs.readFileSync(path.join(root, 'extension/_locales/es/messages.json'), 'utf8'));
  const untranslated = vaultTexts.filter((text) => { const entry = es[controlPanelMap[text]]; return !entry || entry.message === text; });
  check(untranslated.length === 0, `extension/ui/vault-page.js copy is translated${untranslated.length ? ': ' + untranslated.join(' | ') : ''}`);
}

// MV3's default CSP blocks inline scripts on extension pages, so a boot call
// placed inline never runs.
const uiDir = path.join(root, 'extension/ui');
for (const file of fs.readdirSync(uiDir).filter((name) => name.endsWith('.html'))) {
  const html = fs.readFileSync(path.join(uiDir, file), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
  const inline = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
    .filter((match) => !/\bsrc\s*=/.test(match[1]) && match[2].trim());
  check(inline.length === 0, `${file} has no inline script`);
}

check(manifest.web_accessible_resources.some((entry) => entry.resources.includes('_locales/*/messages.json')),
  'content scripts can fetch the locale catalogs');

// The language picker lives only in the control panel's Advanced settings, as
// a themed select right after the Theme card.
{
  const panelHtml = fs.readFileSync(path.join(root, 'extension/ui/control_panel.html'), 'utf8');
  const barPage = fs.readFileSync(path.join(root, 'extension/ui/heads-up.html'), 'utf8') + fs.readFileSync(path.join(root, 'extension/ui/heads-up.js'), 'utf8');
  const advancedStart = panelHtml.indexOf('<section class="content-section" id="advanced">');
  const advancedEnd = panelHtml.indexOf('</section>', advancedStart);
  const picker = panelHtml.match(/<select\b[^>]*\bid="fsbUiLocaleSelect"[^>]*>/);
  check(advancedStart !== -1 && picker && picker.index > advancedStart && picker.index < advancedEnd
      && /\bclass="form-select"/.test(picker[0]) && /\btranslate="no"/.test(picker[0])
      && (panelHtml.match(/fsbUiLocaleSelect/g) || []).length === 1,
    'the control panel has one language picker, a form-select inside Advanced settings');
  check(picker && panelHtml.indexOf('id="themeModeToggle"') < picker.index
      && panelHtml.indexOf('data-i18n="lang_auto_hint"') > advancedStart
      && panelHtml.indexOf('data-i18n="lang_auto_hint"') < picker.index,
    'the Language card follows the Theme card and explains the automatic choice');
  check(!panelHtml.includes('fsb-locale-control'), 'the control panel header has no language picker');
  check(!barPage.includes('fsbUiLocaleSelect') && !barPage.includes('mountSelect'), 'the bar on the page has no language picker');
}

const optionsSource = fs.readFileSync(path.join(root, 'extension/ui/options.js'), 'utf8');
check(optionsSource.includes("hint.textContent = fsbUiLine('Automation prohibited for this origin. ')\n          + (classified.reason || '');"),
  'the blocked-origin hint keeps its denial reason');

const getMessageCalls = [];
globalThis.chrome = { i18n: { getMessage(key, subs) { getMessageCalls.push(subs); return 'Actions: '; } } };
locale.setBrowserTag('en');
locale.setOverride(null);
check(locale.text('probe_missing_key', 'Actions: 5', { count: 5 }) === 'Actions: 5', 'named substitutions keep their values when the catalog lacks the key');
check(getMessageCalls.length === 0, 'chrome.i18n.getMessage never receives named substitutions');
check(locale.t('probe_missing_key') === 'Actions: ' && getMessageCalls.length === 1, 'plain lookups still fall back to chrome.i18n');
// chrome.i18n.getMessage answers in the UI language, so it must stay quiet
// while Chrome's list picks a different one.
locale.setPreferredLanguages(['ja']);
check(locale.t('probe_missing_key') === 'probe_missing_key' && getMessageCalls.length === 1,
  'no chrome.i18n fallback while the automatic language differs from the UI language');
locale.setPreferredLanguages(['en-GB', 'ja']);
check(locale.t('probe_missing_key') === 'Actions: ' && getMessageCalls.length === 2,
  'the chrome.i18n fallback returns when the automatic language is the UI language');
locale.setPreferredLanguages(null);
delete globalThis.chrome;

// Every static data-i18n text and data-i18n-attr value must equal its English
// message, or apply() will treat it as page-owned and never translate it.
function norm(value) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
}

function decodeEntities(value) {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_all, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_all, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&middot;/g, '·')
    .replace(/&rarr;/g, '→')
    .replace(/&times;/g, '×')
    .replace(/&amp;/g, '&');
}

function staticMismatches(file) {
  const source = fs.readFileSync(path.join(root, file), 'utf8')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '');
  const misses = [];
  const open = [];
  const token = /<\/([A-Za-z0-9]+)\s*>|<([A-Za-z0-9]+)((?:\s+[^\s=>]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>|([^<]+)/g;
  let match;
  while ((match = token.exec(source))) {
    if (match[1]) {
      const name = match[1].toLowerCase();
      for (let n = open.length - 1; n >= 0; n -= 1) {
        if (open[n].name !== name) continue;
        const frame = open.splice(n)[0];
        if (frame.key && norm(frame.text) !== norm(englishCatalog[frame.key] && englishCatalog[frame.key].message)) {
          misses.push(`${frame.key}: "${norm(frame.text)}"`);
        }
        break;
      }
      continue;
    }
    if (match[2]) {
      const name = match[2].toLowerCase();
      // apply() skips keyed nodes with child markup, so they would never translate.
      for (const frame of open) {
        if (frame.key) misses.push(`${frame.key}: contains <${name}> markup`);
      }
      const attrs = {};
      for (const attr of (match[3] || '').matchAll(/([^\s=]+)\s*=\s*"([^"]*)"/g)) attrs[attr[1]] = decodeEntities(attr[2]);
      for (const part of (attrs['data-i18n-attr'] || '').split(',')) {
        const bits = part.split(':');
        if (bits.length !== 2) continue;
        const key = bits[1].trim();
        if (norm(attrs[bits[0].trim()]) !== norm(englishCatalog[key] && englishCatalog[key].message)) {
          misses.push(`${key}: ${bits[0].trim()}="${attrs[bits[0].trim()]}"`);
        }
      }
      if (match[4] === '/' || /^(img|input|br|hr|meta|link|source)$/.test(name)) continue;
      open.push({ name, key: attrs['data-i18n'] || null, text: '' });
      continue;
    }
    const value = decodeEntities(match[5]);
    for (const frame of open) frame.text += value;
  }
  return misses;
}

for (const file of [
  'extension/ui/control_panel.html',
  'extension/ui/heads-up.html',
  'extension/ui/credential-sheet.html',
  'extension/ui/microphone-permission.html',
  'extension/ui/onboarding.html'
]) {
  const misses = staticMismatches(file);
  check(misses.length === 0, `${file} static i18n text matches the English catalog${misses.length ? ' (' + misses.slice(0, 3).join('; ') + ')' : ''}`);
}

function fakeNode(attrs, textContent) {
  return {
    attrs: Object.assign({}, attrs),
    textContent,
    childNodes: [],
    get firstChild() { return null; },
    getAttribute(name) { return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null; },
    setAttribute(name, value) { this.attrs[name] = String(value); },
    removeAttribute(name) { delete this.attrs[name]; }
  };
}

function fakeSelect() {
  const doc = {
    createElement() {
      return { attrs: {}, setAttribute(name, value) { this.attrs[name] = String(value); } };
    }
  };
  return {
    attrs: {},
    options: [],
    listeners: {},
    value: '',
    ownerDocument: doc,
    getAttribute(name) { return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null; },
    setAttribute(name, value) { this.attrs[name] = String(value); },
    appendChild(node) { this.options.push(node); },
    addEventListener(type, fn) { this.listeners[type] = fn; }
  };
}

function fakeDoc(nodes) {
  return {
    querySelectorAll(selector) {
      const name = selector.slice(1, -1);
      return nodes.filter((node) => node.getAttribute(name) != null);
    }
  };
}

// A separate resolver instance with the shipped catalogs, so these checks do
// not disturb the seeded instance above.
const shippedCatalogs = {};
for (const code of locale.PUBLIC_LOCALES) {
  const file = path.join(root, 'extension/_locales', locale.folderFor(code), 'messages.json');
  shippedCatalogs[code] = locale.parseMessages(JSON.parse(fs.readFileSync(file, 'utf8')));
}
function freshLocale(globals) {
  const sandbox = Object.assign({ module: undefined }, globals || {});
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  for (const file of ['extension/utils/ui-locale.js', 'extension/utils/copy-exact.js']) {
    vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), sandbox);
  }
  for (const code of Object.keys(shippedCatalogs)) sandbox.fsbUiLocale.setCatalog(code, shippedCatalogs[code]);
  return sandbox;
}

function extractNamedFunction(source, name) {
  const start = source.indexOf('function ' + name + '(');
  if (start === -1) throw new Error('missing function ' + name);
  const bodyStart = source.indexOf('{', start);
  let depth = 0;
  for (let index = bodyStart; index < source.length; index++) {
    if (source[index] === '{') depth += 1;
    if (source[index] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  throw new Error('unbalanced function ' + name);
}

// text() translates a substitution only when it is marked as FSB's own copy.
{
  const shipped = freshLocale().fsbUiLocale;
  const template = 'Failed to start replay: $ERROR$';
  const key = shipped.exact[template];
  for (const code of shipped.PUBLIC_LOCALES.filter((code) => code !== 'en')) {
    shipped.setOverride(code);
    const filled = (reason) => shippedCatalogs[code][key].replace('$ERROR$', () => reason);
    for (const error of ['Already completed', 'Session not found', 'Unknown error']) {
      const subs = Object.freeze({ error: Object.freeze({ english: error }) });
      const reason = shippedCatalogs[code][shipped.exact[error]];
      check(shipped.text(key, template, subs) === filled(reason), `${code} text() translates the catalog reason ${error}`);
      check(shipped.text('missing_key', template, subs) === 'Failed to start replay: ' + reason && subs.error.english === error,
        `${code} text() translates substitutions in an English fallback without changing the input`);
      check(shipped.text(key, template, { error }) === filled(error),
        `${code} text() shows a plain substitution as given, even if it matches ${error}`);
    }
    check(shipped.text('missing_raw_key', '$NAME$ on $DOMAIN$ ($COUNT$)',
      { name: 'Grok Build', domain: 'shop.example', count: 3 }) === 'Grok Build on shop.example (3)',
    `${code} text() keeps provider names, domains, and numbers unchanged`);
    check(shipped.t(key, { error: 'Already completed' }) === filled('Already completed')
        && shipped.text('missing_positional_key', '$1', ['Already completed']) === 'Already completed',
      `${code} low-level and positional substitutions remain raw`);
  }
}

// Provider names survive every catalog, and no template token is left behind.
// The control panel's templates are registered too, so they are covered here.
{
  const leakSandbox = freshLocale();
  vm.runInContext(fs.readFileSync(path.join(root, 'extension/utils/panel-exact.js'), 'utf8'), leakSandbox);
  const shipped = leakSandbox.fsbUiLocale;
  const subs = { name: 'Grok Build', reason: 'x', code: 'activation_failed', error: 'Grok Build stopped', number: 3 };
  const templates = Object.keys(shipped.exact).filter((english) => english.includes('$NAME$'));
  const leaks = [];
  for (const code of shipped.PUBLIC_LOCALES) {
    shipped.setOverride(code);
    for (const english of templates) {
      const shown = shipped.line(english, subs);
      if (!shown.includes('Grok Build') || shown.includes('$')) leaks.push(`${code}: ${shown}`);
    }
    const reason = shipped.line('the agent process could not be verified');
    const start = shipped.line('$NAME$ could not start a delegated browser run because $REASON$ ($CODE$). Test Connection may still succeed because it does not start a delegated run. Retry the message or review provider setup.',
      { name: 'Grok Build', reason, code: 'activation_failed' });
    if (!start.includes(reason) || !start.includes('activation_failed')) leaks.push(`${code}: ${start}`);
    if (code !== 'en' && reason === 'the agent process could not be verified') leaks.push(`${code}: untranslated reason`);
  }
  check(templates.length >= 20 && leaks.length === 0,
    `$NAME$ templates keep the provider name and fill every token in all locales${leaks.length ? ': ' + leaks.slice(0, 3).join(' | ') : ''}`);
  for (const code of ['ja', 'ko']) {
    shipped.setOverride(code);
    check(shipped.t('copy_ca4a99be2b').includes('Grok Build'), `${code} Grok Build cleanup copy keeps the provider name`);
  }
}

// The overlay translates the English labels the service worker sends, keeps
// the active-phase ellipsis, and leaves AI and task text alone.
{
  const overlaySource = fs.readFileSync(path.join(root, 'extension/content/visual-feedback.js'), 'utf8');
  const slice = overlaySource.slice(overlaySource.indexOf('function ov('), overlaySource.indexOf('var chromeRoots'));
  const shipped = freshLocale().fsbUiLocale;
  shipped.setOverride('ja');
  const overlay = { fsbUiLocale: shipped };
  overlay.globalThis = overlay;
  vm.createContext(overlay);
  vm.runInContext(slice, overlay);
  const ja = shippedCatalogs.ja;
  check(overlay.overlayLabel('Acting…') === ja.entry_phase_acting + '…', 'overlay pill translates the phase and keeps the ellipsis');
  check(overlay.overlayLabel('Task completed') === ja.copy_71fea45d26, 'overlay detail translates the default completion line');
  check(overlay.overlayLabel('Done') === ja.entry_done_pill && overlay.overlayLabel('Planning…') === ja.entry_planning + '…',
    'overlay reuses the existing Done and Planning keys');
  for (const raw of ['Clicked the Submit button', '3/10 companies', '', '…', 'constructor']) {
    check(overlay.overlayLabel(raw) === raw, `overlay leaves ${JSON.stringify(raw)} as sent`);
  }

  // A language change redraws the status pill's line and the label of the button
  // that opens the bar from the English they were written from.
  for (const name of ['ownedText', 'refreshOwnedChrome']) vm.runInContext(extractNamedFunction(overlaySource, name), overlay);
  const status = fakeNode({}, '');
  const open = fakeNode({}, '');
  const overlayRoot = {
    querySelector: (selector) => ({ '.pl-in': status, '.pl-open': open })[selector] || null,
    querySelectorAll: () => []
  };
  overlay.writeLabel(status, 'Watching DOM for change');
  overlay.writeKeyed(open, 'headsup_open', 'Steer or stop the autopilot', null, 'aria-label');
  check(status.textContent === ja.entry_detail_watching && open.getAttribute('aria-label') === ja.headsup_open,
    'the status pill line and its open label render in the active language');
  const de = shippedCatalogs.de;
  shipped.setOverride('de');
  overlay.refreshOwnedChrome(overlayRoot);
  check(status.textContent === de.entry_detail_watching && open.getAttribute('aria-label') === de.headsup_open,
    'a language change redraws the status pill line and its open label');
  // Hebrew lines read right to left inside the overlay's left-to-right frame;
  // text the overlay passes through as sent lets the browser pick a direction.
  const he = shippedCatalogs.he;
  shipped.setOverride('he');
  overlay.refreshOwnedChrome(overlayRoot);
  check(status.textContent === he.entry_detail_watching && status.attrs.dir === 'rtl' && open.getAttribute('aria-label') === he.headsup_open,
    'a switch to Hebrew redraws the status pill line right to left');
  shipped.setOverride('de');
  overlay.refreshOwnedChrome(overlayRoot);
  check(status.attrs.dir === 'ltr', 'a switch back from Hebrew restores a left-to-right pill line');
  const passthrough = fakeNode({}, '');
  overlay.writeLabel(passthrough, 'Clicked the Submit button');
  check(passthrough.attrs.dir === 'auto', 'pill text the overlay passes through as sent takes its direction from its own letters');
  status.textContent = 'Clicked the Submit button';
  shipped.setOverride('ja');
  overlay.refreshOwnedChrome(overlayRoot);
  check(status.textContent === 'Clicked the Submit button' && open.getAttribute('aria-label') === ja.headsup_open,
    'a language change leaves pill text that was replaced since its label was written');

  // The trigger badge and the replay speed labels are written from a template
  // and its subs, so a switch redraws them too.
  const watchingEl = fakeNode({}, '');
  const firedEl = fakeNode({}, '');
  const speedButton = fakeNode({}, '2×');
  const keyedRoot = {
    querySelector: (selector) => ({
      '.badge-watching': watchingEl, '.badge-fired': firedEl, '.fsb-replay-speed': speedButton
    })[selector] || null,
    querySelectorAll: () => []
  };
  overlay.writeKeyed(watchingEl, 'entry_watching', '$COUNT$ watching', { count: 2 });
  overlay.writeKeyed(firedEl, 'entry_fired', '$COUNT$ fired', { count: 1 });
  overlay.writeKeyed(speedButton, 'entry_replay_speed', 'Replay speed $SPEED$. Activate to change to $NEXT$', { speed: '2×', next: '4×' }, 'aria-label');
  overlay.writeKeyed(speedButton, 'entry_replay_speed_title', 'Replay speed: $SPEED$ (click to change)', { speed: '2×' }, 'title');
  const keyedIn = (cat) => ({
    watching: cat.entry_watching.replace('$COUNT$', '2'),
    fired: cat.entry_fired.replace('$COUNT$', '1'),
    speed: cat.entry_replay_speed.replace('$SPEED$', '2×').replace('$NEXT$', '4×'),
    speedTitle: cat.entry_replay_speed_title.replace('$SPEED$', '2×')
  });
  const keyedNow = () => ({
    watching: watchingEl.textContent, fired: firedEl.textContent,
    speed: speedButton.getAttribute('aria-label'), speedTitle: speedButton.getAttribute('title')
  });
  check(JSON.stringify(keyedNow()) === JSON.stringify(keyedIn(ja)), 'badge and replay speed labels render in the active language');
  shipped.setOverride('de');
  overlay.refreshOwnedChrome(keyedRoot);
  check(JSON.stringify(keyedNow()) === JSON.stringify(keyedIn(de)) && speedButton.textContent === '2×',
    'a language change redraws the trigger badge and the replay speed labels');
  firedEl.textContent = '--';
  speedButton.setAttribute('title', 'set elsewhere');
  shipped.setOverride('ja');
  overlay.refreshOwnedChrome(keyedRoot);
  check(firedEl.textContent === '--' && speedButton.getAttribute('title') === 'set elsewhere'
      && speedButton.getAttribute('aria-label') === keyedIn(ja).speed && watchingEl.textContent === keyedIn(ja).watching,
    'a language change leaves keyed text and attributes that were replaced since');
  check(overlaySource.includes("writeKeyed(this.watchingEl, 'entry_watching', '$COUNT$ watching', { count: watching })")
      && overlaySource.includes("writeKeyed(this.firedEl, 'entry_fired', '$COUNT$ fired', { count: fired })")
      && /this\.firedSepEl = [^\n]+\n\s*watchChrome\(this\.root\);/.test(overlaySource)
      && overlaySource.includes("writeKeyed(button, 'entry_replay_speed', ")
      && overlaySource.includes("writeKeyed(button, 'entry_replay_speed_title', "),
    'the trigger badge and replay speed write through writeKeyed(), and the badge is a watched root');

  const englishCatalogMessages = JSON.parse(fs.readFileSync(path.join(root, 'extension/_locales/en/messages.json'), 'utf8'));
  const labelMisses = Object.entries(overlay.OVERLAY_LABELS)
    .filter(([english, key]) => !englishCatalogMessages[key] || englishCatalogMessages[key].message !== english);
  check(labelMisses.length === 0, `overlay label keys match the English catalog${labelMisses.length ? ': ' + labelMisses.map(([e]) => e).join(' | ') : ''}`);
  const ovMisses = [];
  for (const match of overlaySource.matchAll(/\bov\('([a-z0-9_]+)',\s*'((?:[^'\\]|\\.)*)'\s*[,)]/g)) {
    const entry = englishCatalogMessages[match[1]];
    if (!entry || entry.message !== match[2].replace(/\\'/g, "'")) ovMisses.push(match[1]);
  }
  check(ovMisses.length === 0, `overlay ov() fallbacks match the English catalog${ovMisses.length ? ': ' + ovMisses.join(', ') : ''}`);
  const keyedMisses = [];
  let keyedCalls = 0;
  for (const match of overlaySource.matchAll(/\bwriteKeyed\([^,]+,\s*'([a-z0-9_]+)',\s*'((?:[^'\\]|\\.)*)'\s*[,)]/g)) {
    keyedCalls += 1;
    const entry = englishCatalogMessages[match[1]];
    if (!entry || entry.message !== match[2].replace(/\\'/g, "'")) keyedMisses.push(match[1]);
  }
  check(keyedCalls >= 5 && keyedMisses.length === 0,
    `overlay writeKeyed() fallbacks match the English catalog${keyedMisses.length ? ': ' + keyedMisses.join(', ') : ''}`);

  // Drift guard: every label and default detail overlay-state.js builds is mapped.
  const overlayState = require('../extension/utils/overlay-state.js');
  const built = new Set();
  const phases = ['analyzing', 'planning', 'thinking', 'acting', 'executing', 'recovering', 'writing', 'switching_tab',
    'tab_switch', 'calling', 'trigger-watch', 'watching', 'complete', 'error'];
  const results = [undefined, 'success', 'partial', 'error', 'stopped'];
  for (const phase of phases) {
    for (const result of results) {
      for (const extra of [{}, { lifecycle: 'final' }, { progressPercent: 40 }]) {
        const state = overlayState.buildOverlayState(Object.assign({ phase, result }, extra), null);
        built.add(state.display.detail);
        if (state.progress) built.add(state.progress.label.replace(/…$/, ''));
      }
    }
  }
  // Fallbacks outside overlay-state.js: the generic detail, the MCP visual
  // session start line and its waiting pill.
  const visualSession = fs.readFileSync(path.join(root, 'extension/utils/mcp-visual-session.js'), 'utf8');
  check(background.includes("|| 'Ready to begin'") && visualSession.includes("label: 'Waiting'"),
    'MCP visual session fallbacks are still the mapped English labels');
  for (const label of ['Working', 'Ready to begin', 'Waiting']) built.add(label);
  // The autopilot loop's own fixed labels: the progress pill while it plans,
  // and the line shown when a reply has neither text nor a call. Its step detail ("Step 3/20: ...") carries the
  // model's words and is shown as sent.
  const loopCore = fs.readFileSync(path.join(root, 'extension/ai/agent-loop-pi.js'), 'utf8');
  const loopContext = fs.readFileSync(path.join(root, 'extension/ai/loop-context.js'), 'utf8');
  const markerBlock = [loopCore.match(/label: phase === 'thinking' \? '([^']+)' : null/), loopContext.match(/toolLabel\(first\.name, first\.args\) : '([^']+)';/)];
  for (const match of markerBlock) if (match) built.add(match[1]);
  const unmapped = [...built].filter((label) => !Object.prototype.hasOwnProperty.call(overlay.OVERLAY_LABELS, label));
  check(markerBlock.every(Boolean) && built.size > 25 && unmapped.length === 0,
    `overlay maps every English label the service worker builds${unmapped.length ? ': ' + unmapped.join(' | ') : ''}`);
}

// Every Grok Build test result writes its translated line.
{
  const optionsSource = fs.readFileSync(path.join(root, 'extension/ui/options.js'), 'utf8');
  check(optionsSource.includes("fsbUiSet(elements.grokBuildCompatibility, 'Verified: Grok protocol, isolation, and cached OAuth checks passed without sending a prompt.')")
      && optionsSource.includes("fsbUiSet(elements.grokBuildCompatibility, 'Compatibility check failed: $ERROR$', { error: result.errorSource || result.error })")
      && optionsSource.includes("fsbUiSet(elements.grokBuildCompatibility, 'Compatibility check failed: installation, version, isolation, ACP, or cached OAuth could not be verified.')"),
    'every Grok Build test result is written through markExact()');
}

// A substitution marked as a catalog source follows the language, raw values
// do not, and the control panel lines that used to be filled or concatenated
// keep their key across a switch.
{
  const shipped = freshLocale().fsbUiLocale;
  const de = shippedCatalogs.de;
  const ja = shippedCatalogs.ja;
  shipped.setOverride('de');
  check(shipped.line('Failed to start replay: $ERROR$', { error: { english: 'Unknown error' } })
      === de.copy_816797656b.replace('$ERROR$', de.panel_27c2ccd962),
    'line() translates a substitution marked as a catalog source');
  check(shipped.line('$NAME$ stopped before the task was complete.', { name: 'Grok Build' }).includes('Grok Build'),
    'line() leaves provider names as sent');

  const optionsSource = fs.readFileSync(path.join(root, 'extension/ui/options.js'), 'utf8');
  const title = fakeNode({}, '');
  const detail = fakeNode({}, '');
  const optionsContext = {
    fsbUiLocale: shipped,
    elements: {
      apiStatusCard: {
        style: {},
        className: '',
        querySelector: (selector) => ({ '.status-title': title, '.status-detail': detail })[selector] || null
      }
    }
  };
  optionsContext.globalThis = optionsContext;
  vm.createContext(optionsContext);
  for (const name of ['fsbUiLine', 'fsbUiSet', 'updateApiStatusCard']) vm.runInContext(extractNamedFunction(optionsSource, name), optionsContext);
  optionsContext.updateApiStatusCard('disconnected', 'No API Key', 'Configure your $NAME$ API key to get started', { name: 'OpenAI' });
  const badge = fakeNode({ 'data-i18n': 'panel_fd05c3a95a' }, 'FSB verifies the required Grok protocol, isolation, and cached OAuth capabilities without sending a prompt.');
  optionsContext.fsbUiSet(badge, 'Compatibility check failed: installation, version, isolation, ACP, or cached OAuth could not be verified.');
  check(detail.textContent === de.copy_ec6c5d7132.replace('$NAME$', 'OpenAI') && badge.textContent === de.copy_62c33d7a6c,
    'the API-key detail and the Grok Build fallback render in the active language');

  shipped.setOverride('ja');
  shipped.apply(fakeDoc([title, detail, badge]));
  check(title.textContent === ja.copy_6bec306893 && detail.textContent === ja.copy_ec6c5d7132.replace('$NAME$', 'OpenAI'),
    'a language change re-renders the API-key title and detail');
  check(badge.textContent === ja.copy_62c33d7a6c,
    'a language change re-renders a Grok Build result instead of the idle hint');
}

// A fallback word inside a sentence is the cataloged one rather than a
// lowercase English literal.
{
  const lowercaseFallbacks = fs.readFileSync(path.join(root, 'extension/ui/options.js'), 'utf8').match(/fsbUiLine\([^\n]*\|\| 'unknown'[^\n]*/g) || [];
  check(lowercaseFallbacks.length === 0,
    `no translated sentence falls back to a lowercase English 'unknown'${lowercaseFallbacks.length ? ': ' + lowercaseFallbacks.join(' | ') : ''}`);
}

// The control panel's retired-provider notice, agent card title and help, and
// both concurrency counters used to be written as filled English. As keyed
// templates they render in the active language and follow a switch without
// another render.
{
  const sandbox = freshLocale();
  vm.runInContext(fs.readFileSync(path.join(root, 'extension/utils/panel-exact.js'), 'utf8'), sandbox);
  const shipped = sandbox.fsbUiLocale;
  const optionsSource = fs.readFileSync(path.join(root, 'extension/ui/options.js'), 'utf8');
  const nodes = {
    retiredAgentProviderNoticeText: fakeNode({ 'data-i18n': 'panel_822a9fabc1' }, 'This provider is no longer available for Autopilot. Select and save another provider before starting a new task.'),
    agentProviderDetailsHeading: fakeNode({ 'data-i18n': 'panel_b6ff7ee96e' }, 'Agent CLI'),
    agentProviderHelp: fakeNode({ 'data-i18n': 'panel_92f1115a37' }, "FSB uses this CLI's existing local sign-in. Test Connection sends one small no-tools validation request."),
    fsbAgentCapCurrentActive: fakeNode({ 'data-i18n': 'panel_dd39c865d3' }, '0 of 8 active'),
    fsbTriggerCapCurrentActive: fakeNode({ 'data-i18n': 'panel_dd39c865d3' }, '0 of 8 active')
  };
  const session = {
    fsbAgentRegistry: { records: { a1: {}, a2: {}, a3: {}, 'legacy:tab-1': {} } },
    fsbTriggerRegistry: { records: { t1: { status: 'armed' }, t2: { status: 'blocked' }, t3: { status: 'needs_attention' }, t4: { status: 'stopped' } } }
  };
  const ctx = {
    fsbUiLocale: shipped,
    providerPanelState: {},
    elements: Object.assign({ fsbAgentCap: { value: '21' }, fsbTriggerCap: { value: '21' } }, nodes),
    grokBuildAuthState: null,
    grokBuildAuthRequest: null,
    renderGrokBuildAuthState() {},
    refreshGrokBuildAuthStatus() { return Promise.resolve(); },
    chrome: { runtime: {}, storage: { session: { get: (key, callback) => callback({ [key]: session[key] }) } } }
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(root, 'extension/ui/cap-counter-helpers.js'), 'utf8'), ctx);
  for (const name of ['fsbUiLine', 'fsbUiSet', 'getAgentProviderLabel', 'renderProviderKind', 'renderCapCounter',
    'refreshActiveAgentCount', 'refreshActiveTriggerCount']) {
    vm.runInContext(extractNamedFunction(optionsSource, name), ctx);
  }
  const keys = { notice: 'panel_cce75d8bcd', heading: 'panel_0126b6243e', help: 'panel_7b94920f6d', counter: 'panel_14deccb47b' };
  const fill = (message, subs) => message.replace(/\$([A-Z_]+)\$/g, (all, name) => (subs[name.toLowerCase()] != null ? String(subs[name.toLowerCase()]) : all));
  const render = (state) => { ctx.providerPanelState = state; ctx.renderProviderKind(); };
  const drawAll = () => {
    render({ requiresProviderReselection: true, providerKind: 'api', retiredAgentProviderId: 'codex' });
    render({ providerKind: 'agent', agentProviderId: 'claude-code' });
    ctx.refreshActiveAgentCount();
    ctx.refreshActiveTriggerCount();
  };
  const expected = (code) => {
    const catalog = shippedCatalogs[code];
    return {
      notice: fill(catalog[keys.notice], { name: 'Codex' }),
      heading: fill(catalog[keys.heading], { name: 'Claude Code' }),
      help: fill(catalog[keys.help], { name: 'Claude Code' }),
      counter: fill(catalog[keys.counter], { active: 3, cap: 21 })
    };
  };
  const shown = () => ({
    notice: nodes.retiredAgentProviderNoticeText.textContent,
    heading: nodes.agentProviderDetailsHeading.textContent,
    help: nodes.agentProviderHelp.textContent,
    agentCounter: nodes.fsbAgentCapCurrentActive.textContent,
    triggerCounter: nodes.fsbTriggerCapCurrentActive.textContent
  });
  const matches = (got, want) => got.notice === want.notice && got.heading === want.heading && got.help === want.help
    && got.agentCounter === want.counter && got.triggerCounter === want.counter;

  shipped.setOverride('en');
  drawAll();
  check(matches(shown(), {
    notice: 'Codex is no longer available for Autopilot. Select and save another provider before starting a new task.',
    heading: 'Claude Code connection',
    help: "FSB uses Claude Code's existing local sign-in. Test Connection sends one small no-tools validation request.",
    counter: '3 of 21 active'
  }), 'the control panel notice, agent card and counters keep their English wording');

  for (const code of shipped.PUBLIC_LOCALES.filter((c) => c !== 'en')) {
    shipped.setOverride(code);
    drawAll();
    const got = shown();
    check(matches(got, expected(code)) && got.agentCounter !== '3 of 21 active',
      `${code} control panel notice, agent card and counters render in the active language`);
    check(fill(shippedCatalogs[code][keys.counter], { active: 0, cap: 8 }) === shippedCatalogs[code].panel_dd39c865d3,
      `${code} live counter reads like the static 0 of 8 hint`);
    render({ providerKind: 'agent', agentProviderId: 'grok-build' });
    check(nodes.agentProviderHelp.textContent === shippedCatalogs[code].copy_df3a34abef
        && nodes.agentProviderDetailsHeading.textContent === fill(shippedCatalogs[code][keys.heading], { name: 'Grok Build' }),
      `${code} Grok Build card renders its help and title in the active language`);
  }

  shipped.setOverride('de');
  drawAll();
  shipped.setOverride('ru');
  shipped.apply(fakeDoc(Object.values(nodes)));
  check(matches(shown(), expected('ru')), 'a language change re-renders the notice, agent card and counters without another render');
  render({ providerKind: 'agent', agentProviderId: 'grok-build' });
  shipped.setOverride('ja');
  shipped.apply(fakeDoc(Object.values(nodes)));
  check(nodes.agentProviderHelp.textContent === shippedCatalogs.ja.copy_df3a34abef,
    'a language change re-renders the Grok Build help');
}

// Every sentence the background can return for a failed agent connection test
// matches a control-panel template, fills back to exactly that sentence, and
// renders from the catalog in every language. A new background sentence with
// no template fails here instead of reaching users in English.
{
  const sandbox = freshLocale();
  vm.runInContext(fs.readFileSync(path.join(root, 'extension/utils/panel-exact.js'), 'utf8'), sandbox);
  const shipped = sandbox.fsbUiLocale;
  const optionsSource = fs.readFileSync(path.join(root, 'extension/ui/options.js'), 'utf8');
  const backgroundSource = fs.readFileSync(path.join(root, 'extension/background.js'), 'utf8');
  const codesSource = backgroundSource.match(/const FSB_AGENT_CONNECTION_FAILURE_CODES = Object\.freeze\(\{[\s\S]*?\}\);/)[0];
  const providerLabels = { 'claude-code': 'Claude Code', 'grok-build': 'Grok Build' };
  const bg = {
    FSB_GROK_BUILD_PROVIDER_ID: 'grok-build',
    command: 'npx -y fsb-mcp-server@latest install --native-host --browser chrome --extension-id abcdefghijklmnopabcdefghijklmnop',
    FsbDelegationProviders: { get: (id) => ({ id, label: providerLabels[id] }) }
  };
  bg.fsbCurrentNativeHostInstallCommand = () => bg.command;
  bg.globalThis = bg;
  vm.createContext(bg);
  vm.runInContext([codesSource, extractNamedFunction(backgroundSource, 'fsbAgentBridgeFailureMessage'),
    extractNamedFunction(backgroundSource, 'fsbAgentConnectionFailureMessage')].join('\n'), bg);
  const sentences = new Set();
  for (const code of Object.keys(vm.runInContext('FSB_AGENT_CONNECTION_FAILURE_CODES', bg))) {
    for (const id of Object.keys(providerLabels)) sentences.add(bg.fsbAgentConnectionFailureMessage(code, id));
  }
  // No failure code reaches the bridge copy, so its codes are listed here.
  for (const code of ['native_host_missing', 'extension_origin_mismatch', 'bridge_session_unavailable', 'bridge_not_ready', 'unrecognized_code']) {
    sentences.add(bg.fsbAgentBridgeFailureMessage(code));
  }
  bg.command = null;
  sentences.add(bg.fsbAgentBridgeFailureMessage('native_host_missing'));
  check(backgroundSource.includes("message: 'Select a supported agent provider.'"), 'the background still sends the invalid-request sentence');
  sentences.add('Select a supported agent provider.');
  sentences.add('Connection test failed');

  const ctx = { fsbUiLocale: shipped };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const name of ['fsbUiLine', 'fsbUiSet', 'agentConnectionFailureTemplates', 'agentConnectionFailureSource', 'renderGrokBuildAuthState', 'updatePendingCount']) {
    vm.runInContext(extractNamedFunction(optionsSource, name), ctx);
  }
  const fillEnglish = (english, subs) => english.replace(/\$([A-Z_]+)\$/g, (all, name) => (subs && subs[name.toLowerCase()] != null ? subs[name.toLowerCase()] : all));
  const unmatched = [];
  const unmapped = [];
  const untranslated = [];
  for (const sentence of sentences) {
    const source = ctx.agentConnectionFailureSource(sentence);
    if (!source || fillEnglish(source.english, source.subs) !== sentence) { unmatched.push(sentence); continue; }
    if (!Object.prototype.hasOwnProperty.call(controlPanelMap, source.english)) { unmapped.push(source.english); continue; }
    for (const code of shipped.PUBLIC_LOCALES.filter((c) => c !== 'en')) {
      shipped.setOverride(code);
      const shown = shipped.line(source.english, source.subs);
      const keepsValues = Object.values(source.subs || {}).every((value) => shown.includes(value));
      if (shown === sentence || !keepsValues || /\$[A-Z_]+\$/.test(shown)) untranslated.push(`${code}: ${shown}`);
    }
  }
  check(sentences.size >= 30 && unmatched.length === 0,
    `every failed connection-test sentence (${sentences.size}) matches a template${unmatched.length ? ': ' + unmatched.join(' | ') : ''}`);
  check(unmapped.length === 0, `connection-test templates resolve on the control panel${unmapped.length ? ': ' + unmapped.join(' | ') : ''}`);
  check(untranslated.length === 0,
    `failed connection tests render translated and keep the provider name or command${untranslated.length ? ': ' + untranslated.slice(0, 3).join(' | ') : ''}`);
  check(ctx.agentConnectionFailureSource('connection test timeout') === null && ctx.agentConnectionFailureSource('') === null,
    'an unknown failure sentence is left as sent');

  // The Grok badge keeps a nested $ERROR$ source live across a switch.
  const failure = ctx.agentConnectionFailureSource(bg.fsbAgentConnectionFailureMessage('sandbox_unavailable', 'grok-build'));
  const badgeText = (code) => {
    shipped.setOverride(code);
    return shipped.line('Compatibility check failed: $ERROR$', { error: shipped.line(failure.english, failure.subs) });
  };
  const expectedRu = badgeText('ru');
  const expectedDe = badgeText('de');
  const badge = fakeNode({ 'data-i18n': 'panel_fd05c3a95a' }, '');
  ctx.fsbUiSet(badge, 'Compatibility check failed: $ERROR$', { error: failure });
  check(badge.textContent === expectedDe && expectedDe.includes('Grok Build') && !expectedDe.includes('strict sandbox'),
    'the Grok badge renders a failed test in the active language');
  shipped.setOverride('ru');
  shipped.apply(fakeDoc([badge]));
  check(badge.textContent === expectedRu && expectedRu !== expectedDe, 'a language change re-renders the failed-test badge');

  // The Grok sign-in pill and the pending-request pill render from the catalog
  // and follow a switch; the live pending pill reads like the static 0 hint.
  const pill = fakeNode({}, '');
  const pending = Object.assign(fakeNode({ 'data-i18n': 'panel_0334c4fb39' }, '0 pending'), { style: {} });
  ctx.elements = {
    grokBuildAuthStatus: pill,
    pendingRequestCount: pending,
    pendingRequestList: { querySelectorAll: () => [{}, {}, {}] }
  };
  const keyFor = (english) => controlPanelMap[english];
  const pillCases = [
    [['unauthenticated'], 'Not connected'],
    [['oauth'], 'Connected with browser OAuth'],
    [['unknown', 'failed'], 'Sign-in failed'],
    [['unknown', 'cancelled'], 'Sign-in cancelled'],
    [['unknown', 'waiting'], 'Waiting for browser sign-in...']
  ];
  for (const code of shipped.PUBLIC_LOCALES.filter((c) => c !== 'en')) {
    shipped.setOverride(code);
    const catalog = shippedCatalogs[code];
    const wrong = pillCases.filter(([args, english]) => {
      ctx.renderGrokBuildAuthState(...args);
      return pill.textContent !== catalog[keyFor(english)] || pill.textContent === english;
    }).map(([, english]) => english);
    ctx.updatePendingCount();
    const pendingKey = keyFor('$COUNT$ pending');
    check(wrong.length === 0 && pending.textContent === catalog[pendingKey].replace('$COUNT$', '3'),
      `${code} Grok sign-in pill and pending count render in the active language${wrong.length ? ': ' + wrong.join(', ') : ''}`);
    check(catalog[pendingKey].replace('$COUNT$', '0') === catalog.panel_0334c4fb39, `${code} live pending count reads like the static 0 hint`);
  }
  shipped.setOverride('de');
  ctx.renderGrokBuildAuthState('unauthenticated');
  ctx.updatePendingCount();
  shipped.setOverride('ja');
  shipped.apply(fakeDoc([pill, pending]));
  check(pill.textContent === shippedCatalogs.ja[keyFor('Not connected')]
      && pending.textContent === shippedCatalogs.ja[keyFor('$COUNT$ pending')].replace('$COUNT$', '3'),
    'a language change re-renders the Grok sign-in pill and the pending count');
}

// Control-panel sections are built as HTML strings. fsbUiHtml() wraps catalog
// copy in the live node fill() writes, and fsbUiTitle() keys tooltips, so a
// language change rewrites generated labels in place instead of leaving the
// language they were rendered in.
{
  const sandbox = freshLocale();
  vm.runInContext(fs.readFileSync(path.join(root, 'extension/utils/panel-exact.js'), 'utf8'), sandbox);
  const shipped = sandbox.fsbUiLocale;
  const optionsSource = fs.readFileSync(path.join(root, 'extension/ui/options.js'), 'utf8');
  const helpers = ['fsbUiLine', 'fsbUiSet', 'fsbUiEscape', 'fsbUiExactKey', 'fsbUiSubsJson', 'fsbUiHtml', 'fsbUiTitle', 'setReplayStepIndicator'];
  const makeContext = (withLocale) => {
    const ctx = withLocale ? { fsbUiLocale: shipped } : {};
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    for (const name of helpers) vm.runInContext(extractNamedFunction(optionsSource, name), ctx);
    return ctx;
  };
  const ctx = makeContext(true);
  const decode = (value) => value.replace(/&(amp|lt|gt|quot|#39);/g, (all, name) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" }[name]));
  const attrsOf = (markup) => Object.fromEntries([...markup.matchAll(/([\w-]+)="([^"]*)"/g)].map((m) => [m[1], decode(m[2])]));
  // Builds the node the browser would parse from fsbUiHtml() output.
  const parseSpan = (markup) => {
    const match = markup.match(/^<span ([^>]*)>([\s\S]*)<\/span>$/);
    return match ? fakeNode(attrsOf(match[1]), decode(match[2])) : null;
  };
  const key = (english) => controlPanelMap[english];

  shipped.setOverride('es');
  const exportLabel = parseSpan(ctx.fsbUiHtml('Export Text'));
  const actions = parseSpan(ctx.fsbUiHtml('$COUNT$ actions', { count: 3 }));
  const nested = parseSpan(ctx.fsbUiHtml('Compatibility check failed: $ERROR$',
    { error: { english: 'Sign in to $NAME$ locally, then try again.', subs: { name: 'OpenCode' } } }));
  const hostileValue = '<img src=x onerror=alert(1)> "q" \'a\' & {}';
  const hostileMarkup = ctx.fsbUiHtml('$COUNT$ actions', { count: hostileValue });
  const hostile = parseSpan(hostileMarkup);
  const notANumber = parseSpan(ctx.fsbUiHtml('$COUNT$ actions', { count: NaN }));
  const tooltip = fakeNode(attrsOf(ctx.fsbUiTitle('Delete memory')), '');
  check(exportLabel && exportLabel.textContent === shippedCatalogs.es[key('Export Text')]
      && actions.textContent === shippedCatalogs.es[key('$COUNT$ actions')].replace('$COUNT$', '3')
      && tooltip.getAttribute('title') === shippedCatalogs.es[key('Delete memory')]
      && tooltip.getAttribute('data-i18n-attr') === 'title:' + key('Delete memory'),
    'generated control-panel copy renders in the active language with its key attached');
  check(!hostileMarkup.includes('<img') && hostile.textContent.includes(hostileValue),
    'a raw substitution stays text in generated markup');

  shipped.setOverride('de');
  shipped.apply(fakeDoc([exportLabel, actions, nested, hostile, notANumber, tooltip]));
  check(exportLabel.textContent === shippedCatalogs.de[key('Export Text')] && exportLabel.textContent === 'Text exportieren'
      && actions.textContent === shippedCatalogs.de[key('$COUNT$ actions')].replace('$COUNT$', '3')
      && tooltip.getAttribute('title') === shippedCatalogs.de[key('Delete memory')],
    'a language change rewrites generated labels and tooltips (Exportar texto becomes Text exportieren)');
  check(nested.textContent.includes('OpenCode') && nested.textContent === shipped.line('Compatibility check failed: $ERROR$',
    { error: shipped.line('Sign in to $NAME$ locally, then try again.', { name: 'OpenCode' }) }),
    'a nested failure source in generated markup follows a language change');
  check(hostile.textContent.includes(hostileValue) && notANumber.textContent.includes('NaN') && !notANumber.textContent.includes('$'),
    'raw and non-finite substitutions survive a language change');

  // A substitution is shown as given even when it matches a catalog sentence:
  // it can be something recorded from a page. Only an explicit source is FSB's
  // own copy.
  const textTemplate = 'Page: $URL$';
  for (const word of ['Ready', 'Password', 'Cancel']) {
    const expected = (code) => shippedCatalogs[code][key(textTemplate)].replace('$URL$', () => word);
    shipped.setOverride('es');
    const recorded = parseSpan(ctx.fsbUiHtml(textTemplate, { url: word }));
    const written = fakeNode({}, '');
    shipped.markExact(written, textTemplate, { url: word });
    check(shipped.exact[word] && expected('es') !== textTemplate.replace('$URL$', word)
        && shipped.line(textTemplate, { url: word }) === expected('es')
        && shipped.text(key(textTemplate), textTemplate, { url: word }) === expected('es')
        && recorded.textContent === expected('es') && written.textContent === expected('es'),
      `recorded text "${word}" keeps its captured words while its label translates`);
    shipped.setOverride('de');
    shipped.apply(fakeDoc([recorded, written]));
    check(recorded.textContent === expected('de') && written.textContent === expected('de'),
      `recorded text "${word}" keeps its captured words after a language change`);
  }

  // The real replay step, as the control panel renders it: the page the step
  // ran on, as recorded.
  const replayContext = makeContext(true);
  vm.runInContext(extractNamedFunction(optionsSource, 'renderStep'), replayContext);
  const replayNodes = {};
  replayContext.escapeHtml = (value) => ctx.fsbUiEscape(value);
  replayContext.document = { getElementById: (id) => (replayNodes[id] = replayNodes[id] || fakeNode({}, '')) };
  const recordedUrl = 'https://shop.example/search?q=Ready&page=$&';
  replayContext.currentReplayData = { steps: [{ action: { tool: 'click', params: {} }, result: { success: true },
    targeting: { url: recordedUrl, origin: 'https://shop.example', logicalTab: 'primary' } }] };
  shipped.setOverride('es');
  replayContext.renderStep(0);
  const recordedMarkup = replayNodes.replayStepContent.innerHTML.match(/<span [^>]*data-i18n-en="Page: [^>]*>[^<]*<\/span>/);
  const recordedRow = recordedMarkup && parseSpan(recordedMarkup[0]);
  const expectedRow = (code) => shippedCatalogs[code][key(textTemplate)].replace('$URL$', () => recordedUrl);
  check(recordedRow && recordedRow.textContent === expectedRow('es')
      && JSON.parse(recordedRow.getAttribute('data-i18n-subs')).url === recordedUrl,
    'renderStep shows the recorded page as captured');
  shipped.setOverride('de');
  shipped.apply(fakeDoc([recordedRow]));
  check(recordedRow.textContent === expectedRow('de'), 'a replay step keeps the recorded page as captured after a language change');
  replayContext.currentReplayData = { steps: [{ action: { tool: 'click', params: {} }, result: { success: true }, targeting: {} }] };
  replayContext.renderStep(0);
  check(!replayNodes.replayStepContent.innerHTML.includes('data-i18n-en="Page: ')
      && !/Selector:|Element Found/.test(replayNodes.replayStepContent.innerHTML),
    'a step with no recorded page shows no page row and no selector or element rows');

  shipped.setOverride('es');
  const typedDomain = ctx.fsbUiLine('Delete saved credential for "$DOMAIN$"? This cannot be undone.', { domain: 'Email' });
  check(typedDomain.includes('Email') && !typedDomain.includes(shippedCatalogs.es[shipped.exact.Email]),
    'a domain the user typed stays as typed even when it matches catalog copy');
  check(shipped.line('Failed to save: $ERROR$', { error: { english: 'Unknown error' } })
      .includes(shippedCatalogs.es[shipped.exact['Unknown error']]),
    'an explicit source translates with its template');
  check(shipped.line('Compatibility check failed: $ERROR$', { error: { english: 'socket closed $& <raw>' } })
      .includes('socket closed $& <raw>'),
    'an explicit source with no catalog entry is shown as sent');
  check(shipped.line('Compatibility check failed: $ERROR$', { error: { english: 'Sign in to $NAME$ locally, then try again.',
    subs: { name: { english: 'The agent' } } } }).includes(shippedCatalogs.es[shipped.exact['The agent']]),
  'a source inside a source translates too');
  check(!extractNamedFunction(fs.readFileSync(path.join(root, 'extension/utils/ui-locale.js'), 'utf8'), 'liveSubs').includes('exactKey'),
    'liveSubs does not look up plain substitutions');

  // FSB's own copy reaches a substitution only as an explicit source.
  check(optionsSource.split("'Failed to load more session events: $ERROR$', { error: { english: error.message } }").length === 2,
    'the control panel marks its own error copy as a source');
  check(!/(?:\|\||\? [^:\n]+ :) '(?:Unknown error|Unknown|this site|The agent|Selected provider)' \}/.test(optionsSource),
    'the control panel passes no literal fallback as a plain substitution');

  const unmapped = ctx.fsbUiHtml('Totally uncataloged words <here>');
  check(unmapped === 'Totally uncataloged words &lt;here&gt;', 'uncataloged copy stays plain escaped text');
  const plain = makeContext(false);
  check(plain.fsbUiHtml('Export Text') === 'Export Text' && plain.fsbUiTitle('Delete') === 'title="Delete"',
    'without a locale the helpers keep their plain output');

  shipped.setOverride('ko');
  const indicator = fakeNode({}, '');
  ctx.setReplayStepIndicator(2, 5, indicator);
  check(indicator.textContent === shippedCatalogs.ko[key('Step $CURRENT$ of $TOTAL$')].replace('$CURRENT$', '2').replace('$TOTAL$', '5'),
    'the replay step counter renders in the active language and word order');
  shipped.setOverride('de');
  shipped.apply(fakeDoc([indicator]));
  check(indicator.textContent === shippedCatalogs.de[key('Step $CURRENT$ of $TOTAL$')].replace('$CURRENT$', '2').replace('$TOTAL$', '5'),
    'a language change rewrites the replay step counter');

  const loadMoreLine = optionsSource.split('\n').find((line) => line.includes('id="loadMoreSessionEvents"')) || '';
  check(!/title="\$\{fsbUiHtml\(/.test(optionsSource) && !optionsSource.includes('title="\' + fsbUiHtml(')
      && !/(aria-label|placeholder|alt|value)="\$\{fsbUiHtml/.test(optionsSource)
      && !optionsSource.includes('escapeHtml(fsbUiHtml') && !optionsSource.includes('fsbUiMarkup(')
      && loadMoreLine && !loadMoreLine.includes('fsbUiHtml('),
    'fsbUiHtml() is only used in text positions, never in attributes or nodes fsbUiSet() writes later');
  // A catalog fallback filled into a variable and escaped later is plain text
  // that a language change cannot reach; render it with fsbUiHtml() instead.
  const filledFallbacks = optionsSource.match(/\|\| *fsbUiLine\([^)]*\)/g) || [];
  check(filledFallbacks.length === 0,
    `generated copy has no filled catalog fallbacks${filledFallbacks.length ? ': ' + filledFallbacks.join(' | ') : ''}`);
}

// The dashboard chart draws its legend, axis titles and tooltip on a canvas,
// so analytics.js translates them itself. The service worker loads the same
// file without the locale helper and keeps English.
{
  const analyticsSource = fs.readFileSync(path.join(root, 'extension/utils/analytics.js'), 'utf8');
  function chartSandbox(withLocale) {
    const sandbox = {
      module: undefined,
      console: { log() {}, warn() {}, error() {} },
      Chart: function (_ctx, config) {
        this.data = config.data;
        this.options = config.options;
        this.updates = 0;
        this.update = () => { this.updates += 1; };
      },
      document: { getElementById: (id) => (id === 'usageChart' ? {} : null), documentElement: { getAttribute: () => 'dark' } }
    };
    sandbox.globalThis = sandbox;
    vm.createContext(sandbox);
    if (withLocale) {
      for (const file of ['extension/utils/ui-locale.js', 'extension/utils/panel-exact.js']) {
        vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), sandbox);
      }
      for (const code of Object.keys(shippedCatalogs)) sandbox.fsbUiLocale.setCatalog(code, shippedCatalogs[code]);
    }
    vm.runInContext(analyticsSource, sandbox);
    // Skip the constructor: it reads chrome.storage and starts a timer.
    const analytics = vm.runInContext('Object.assign(Object.create(FSBAnalytics.prototype), { usageData: [], chart: null })', sandbox);
    return { sandbox, analytics };
  }
  function chartText(analytics, sandbox) {
    const chart = analytics.chart;
    const formatted = vm.runInContext('(1234).toLocaleString()', sandbox);
    return {
      legend: chart.data.datasets.map((d) => d.label),
      x: chart.options.scales.x.title.text,
      y: chart.options.scales.y.title.text,
      tooltip: chart.options.plugins.tooltip.callbacks.label({ dataset: chart.data.datasets[0], parsed: { y: 1234 } }),
      formatted
    };
  }

  const english = chartSandbox(false);
  english.analytics.initializeChart();
  const en = chartText(english.analytics, english.sandbox);
  check(JSON.stringify(en.legend) === JSON.stringify(['Input Tokens', 'Output Tokens']) && en.x === 'Time' && en.y === 'Tokens'
      && en.tooltip === `Input Tokens: ${en.formatted} tokens`,
    'without the locale helper (service worker) the chart stays in English');
  english.analytics.updateChartLocale();
  check(english.analytics.chart.data.datasets[0].label === 'Input Tokens', 'updateChartLocale is safe without the locale helper');

  const localized = chartSandbox(true);
  localized.sandbox.fsbUiLocale.setOverride('ja');
  localized.analytics.initializeChart();
  const ja = chartText(localized.analytics, localized.sandbox);
  const jaCat = shippedCatalogs.ja;
  check(JSON.stringify(ja.legend) === JSON.stringify([jaCat.panel_c54a41f6d6, jaCat.panel_a0a1074faa])
      && ja.x === jaCat.panel_33b93476cf && ja.y === jaCat.panel_a039dfb962,
    'chart legend and axis titles follow a ja override');
  check(ja.tooltip === `${jaCat.panel_c54a41f6d6}: ${jaCat.panel_88cc87e3a4.replace('$COUNT$', ja.formatted)}`,
    'chart tooltip fills the translated token count');
  const weekdays = localized.analytics.getChartData('7d').labels;
  check(weekdays.length === 8 && weekdays.every((label) => ['日', '月', '火', '水', '木', '金', '土'].includes(label)),
    'weekly chart ticks use the UI language');

  localized.sandbox.fsbUiLocale.setOverride('de');
  localized.analytics.chartTimeRange = '30d';
  const updatesBefore = localized.analytics.chart.updates;
  localized.analytics.updateChartLocale();
  const de = chartText(localized.analytics, localized.sandbox);
  const deCat = shippedCatalogs.de;
  check(de.legend[0] === deCat.panel_c54a41f6d6 && de.x === deCat.panel_33b93476cf && de.y === deCat.panel_a039dfb962
      && localized.analytics.chart.data.labels.length === 31 && localized.analytics.chart.updates === updatesBefore + 1,
    'updateChartLocale re-labels the chart in place for the range on screen');

  const optionsSourceForChart = fs.readFileSync(path.join(root, 'extension/ui/options.js'), 'utf8');
  check(optionsSourceForChart.includes('fsbUiLocale.onChange(() => analytics.updateChartLocale())'),
    'the control panel re-labels the chart on a language change');
}

async function asyncChecks() {
  const requested = [];
  await locale.loadCatalogs((url) => {
    requested.push(url);
    return Promise.resolve({ json: () => ({}) });
  }, ['ko', 'zh-TW']);
  check(JSON.stringify(requested) === JSON.stringify(['_locales/ko/messages.json', '_locales/zh_TW/messages.json']),
    'loadCatalogs fetches only the requested locales');
  const realFetch = globalThis.fetch;
  let fetched = 0;
  globalThis.fetch = () => { fetched += 1; return Promise.reject(new Error('unexpected fetch')); };
  await locale.ensureCatalog('ko');
  globalThis.fetch = realFetch;
  check(fetched === 0, 'ensureCatalog does not refetch a loaded catalog');

  locale.setCatalog('en', { probe_count: '0 of 8 active', probe_title: 'Agent CLI', probe_label: 'Consent mode for origin', shell_ready: 'Ready', shell_working: 'Working' });
  locale.setCatalog('de', { probe_count: '0 von 8 aktiv', probe_title: 'Agent-CLI', probe_label: 'Einwilligungsmodus für Ursprung', shell_ready: 'Bereit', shell_working: 'Arbeitet' });
  locale.setBrowserTag('en');
  locale.setOverride('de');

  const counter = fakeNode({ 'data-i18n': 'probe_count' }, '3 of 4 active');
  const heading = fakeNode({ 'data-i18n': 'probe_title' }, '\n      Agent CLI\n    ');
  const clonedRow = fakeNode({ 'data-i18n-attr': 'aria-label:probe_label', 'aria-label': 'Consent mode for example.com' }, '');
  const templateRow = fakeNode({ 'data-i18n-attr': 'aria-label:probe_label', 'aria-label': 'Consent mode for origin' }, '');
  locale.apply(fakeDoc([counter, heading, clonedRow, templateRow]));
  check(counter.textContent === '3 of 4 active', 'apply leaves static text that a page script replaced');
  check(heading.textContent === 'Agent-CLI', 'apply translates static text that still shows its catalog message');
  check(clonedRow.getAttribute('aria-label') === 'Consent mode for example.com', 'apply leaves attributes that a page script replaced');
  check(templateRow.getAttribute('aria-label') === 'Einwilligungsmodus für Ursprung', 'apply translates attributes that still show their catalog message');

  const withMarkup = fakeNode({ 'data-i18n': 'probe_title' }, 'Agent CLI');
  withMarkup.children = [{}];
  locale.apply(fakeDoc([withMarkup]));
  check(withMarkup.textContent === 'Agent CLI', 'apply leaves static nodes that hold child markup');

  const status = fakeNode({ 'data-i18n': 'shell_ready' }, 'Ready');
  locale.markExact(status, 'Working');
  check(status.textContent === 'Arbeitet' && status.getAttribute('data-i18n-shown') === 'Arbeitet', 'fill records the shown text');
  status.textContent = 'Owned by Ada';
  locale.apply(fakeDoc([status]));
  check(status.textContent === 'Owned by Ada', 'apply leaves a live node that a page script overwrote');
  check(status.getAttribute('data-i18n-live') === null, 'apply drops the live key of an overwritten node');

  const runner = fakeNode({}, '');
  locale.markExact(runner, 'Working');
  locale.setOverride(null);
  locale.apply(fakeDoc([runner]));
  check(runner.textContent === 'Working', 'apply re-translates a live node it still owns');
  locale.markExact(runner, 'Clicking the submit button');
  check(runner.getAttribute('data-i18n-live') === null && runner.getAttribute('data-i18n-shown') === null,
    'markExact with uncataloged text clears the previous live key');
  locale.apply(fakeDoc([runner]));
  check(runner.textContent === 'Clicking the submit button', 'apply does not bring back a cleared live string');

  const select = fakeSelect();
  locale.mountSelect(select);
  check(select.value === '', 'a new picker starts on Automatic');
  await locale.saveOverride('de');
  check(select.value === 'de', 'the picker follows a language change made elsewhere');
  await locale.saveOverride(null);
  check(select.value === '', 'the picker follows a return to the automatic language');

  {
    const shipped = freshLocale().fsbUiLocale;
    const picker = fakeSelect();
    shipped.mountSelect(picker);
    const automatic = picker.options[0];
    check(picker.options.length === 16 && automatic.value === ''
        && automatic.attrs['data-i18n'] === 'lang_follow_browser' && automatic.textContent === 'Automatic',
      'the picker lists Automatic, keyed for translation, before the fifteen languages');
    check(JSON.stringify(picker.options.slice(1).map((o) => o.textContent)) === JSON.stringify(autonyms),
      'the picker lists each language by its own name');
    check(shippedCatalogs.ja.lang_follow_browser === '自動' && shippedCatalogs.de.lang_follow_browser === 'Automatisch',
      'Automatic is translated in the catalogs');
  }

  let refreshed = 0;
  locale.onChange(function () { refreshed += 1; });
  locale.refresh();
  check(refreshed === 1, 'refresh runs onChange callbacks so pages can sync after boot');

  // Content scripts are re-injected into live tabs. The second run must keep
  // the booted instance and its override.
  locale.setOverride('de');
  new Function(source)();
  check(globalThis.fsbUiLocale === locale, 're-injection keeps the booted instance');
  check(locale.t('shell_working') === 'Arbeitet', 're-injection keeps the active override');
  locale.setOverride(null);

  // Content scripts draw overlay text before boot() finishes, through
  // chrome.i18n in the browser language. boot() must load that catalog too, or
  // the text is never recognised and replaced once the stored override applies.
  const jaOverlay = { probe_overlay: { message: 'FSB が自動化中' } };
  const enOverlay = { probe_overlay: { message: 'FSB Automating' } };
  locale.setCatalog('en', {});
  locale.setCatalog('ja', {});
  locale.setBrowserTag(null);
  const bootRequests = [];
  const fetchBeforeBoot = globalThis.fetch;
  globalThis.chrome = {
    i18n: { getUILanguage: () => 'ja', getMessage: (key) => (jaOverlay[key] ? jaOverlay[key].message : '') },
    storage: { local: { get: (_key, cb) => cb({ fsbUiLocale: 'en' }) }, onChanged: { addListener() {} } },
    runtime: { getURL: (file) => file }
  };
  globalThis.fetch = (url) => {
    bootRequests.push(url);
    return Promise.resolve({ json: () => (url.indexOf('/ja/') !== -1 ? jaOverlay : enOverlay) });
  };
  const drawnBeforeBoot = locale.text('probe_overlay', 'FSB Automating');
  try {
    await locale.boot();
  } finally {
    globalThis.fetch = fetchBeforeBoot;
    delete globalThis.chrome;
  }
  check(drawnBeforeBoot === 'FSB が自動化中', 'text drawn before boot follows the browser language');
  check(bootRequests.indexOf('_locales/ja/messages.json') !== -1 && bootRequests.indexOf('_locales/en/messages.json') !== -1,
    'content-script boot loads the browser catalog next to the override');
  check(locale.isMessage('probe_overlay', drawnBeforeBoot), 'boot recognises browser-language text drawn before it finished');
  check(locale.t('probe_overlay') === 'FSB Automating', 'the stored override applies after boot');
  locale.setOverride(null);
  locale.setBrowserTag(null);
  locale.setPreferredLanguages(null);

  // boot() reads Chrome's preferred-languages list before it loads catalogs.
  // getAcceptLanguages() returns a promise in MV3 and takes a callback in
  // older builds; navigator.languages stands in when the API is missing.
  function bootSandbox(i18n, extra) {
    const requests = [];
    const sandbox = freshLocale(Object.assign({
      chrome: {
        i18n: Object.assign({ getUILanguage: () => 'ja', getMessage: () => '' }, i18n),
        storage: { local: { get: (_key, cb) => cb({}) }, onChanged: { addListener() {} } },
        runtime: { getURL: (file) => file }
      },
      fetch: (url) => { requests.push(url); return Promise.resolve({ json: () => ({}) }); }
    }, extra || {}));
    return { api: sandbox.fsbUiLocale, requests };
  }
  const promiseBoot = bootSandbox({ getAcceptLanguages: () => Promise.resolve(['ko-KR', 'en-US']) });
  await promiseBoot.api.boot();
  check(promiseBoot.api.current() === 'ko', 'boot takes the language from getAcceptLanguages() (promise form)');
  check(['_locales/ko/messages.json', '_locales/ja/messages.json', '_locales/en/messages.json']
    .every((file) => promiseBoot.requests.indexOf(file) !== -1) && promiseBoot.requests.length === 3,
  'content-script boot loads the automatic, UI-language, and English catalogs');
  const callbackBoot = bootSandbox({ getAcceptLanguages: (cb) => { cb(['it', 'de-CH']); } });
  await callbackBoot.api.boot();
  check(callbackBoot.api.current() === 'de', 'boot takes the language from getAcceptLanguages() (callback form)');
  const navigatorBoot = bootSandbox({}, { navigator: { languages: ['es-MX', 'en'] } });
  await navigatorBoot.api.boot();
  check(navigatorBoot.api.current() === 'es', 'boot falls back to navigator.languages when getAcceptLanguages() is missing');
  const emptyBoot = bootSandbox({ getAcceptLanguages: () => Promise.resolve([]) }, { navigator: { languages: ['zh-TW'] } });
  await emptyBoot.api.boot();
  check(emptyBoot.api.current() === 'zh-TW', 'an empty getAcceptLanguages() list falls back to navigator.languages');
  const failingBoot = bootSandbox({ getAcceptLanguages: () => Promise.reject(new Error('no list')) });
  await failingBoot.api.boot();
  check(failingBoot.api.current() === 'ja', 'with no language list at all the UI language decides');

  // Extension pages carry the active language on <html lang>; host pages that
  // run the content scripts are never touched.
  const extensionPage = freshLocale({
    location: { protocol: 'chrome-extension:' },
    document: { documentElement: fakeNode({}, ''), querySelectorAll: () => [] }
  });
  const pageLang = () => extensionPage.document.documentElement.getAttribute('lang');
  extensionPage.fsbUiLocale.setOverride('ja');
  extensionPage.fsbUiLocale.refresh();
  check(pageLang() === 'ja', 'a language change sets <html lang> on extension pages');
  extensionPage.fsbUiLocale.setOverride('zh-TW');
  extensionPage.fsbUiLocale.refresh();
  check(pageLang() === 'zh-TW', '<html lang> uses the public locale code');
  const pageDir = () => extensionPage.document.documentElement.getAttribute('dir');
  check(pageDir() === 'ltr', 'a left-to-right language sets <html dir="ltr">');
  extensionPage.fsbUiLocale.setOverride('he');
  extensionPage.fsbUiLocale.refresh();
  check(pageLang() === 'he' && pageDir() === 'rtl', 'Hebrew sets <html lang="he" dir="rtl"> on extension pages');
  check(extensionPage.fsbUiLocale.direction() === 'rtl', 'direction() follows the active language');
  extensionPage.fsbUiLocale.setOverride('de');
  extensionPage.fsbUiLocale.refresh();
  check(pageDir() === 'ltr', 'leaving Hebrew restores <html dir="ltr">');

  const bootedPage = freshLocale({
    location: { protocol: 'chrome-extension:' },
    document: { documentElement: fakeNode({ lang: 'en' }, ''), querySelectorAll: () => [] },
    chrome: {
      i18n: { getUILanguage: () => 'en-US', getMessage: () => '' },
      storage: { local: { get: (_key, cb) => cb({ fsbUiLocale: 'ko' }) }, onChanged: { addListener() {} } },
      runtime: { getURL: (file) => file }
    },
    fetch: () => Promise.resolve({ json: () => ({}) })
  });
  await bootedPage.fsbUiLocale.boot();
  check(bootedPage.document.documentElement.getAttribute('lang') === 'ko', 'boot() sets <html lang> from the stored language');

  const automaticPage = freshLocale({
    location: { protocol: 'chrome-extension:' },
    document: { documentElement: fakeNode({ lang: 'en' }, ''), querySelectorAll: () => [] },
    chrome: {
      i18n: { getUILanguage: () => 'en-US', getMessage: () => '', getAcceptLanguages: () => Promise.resolve(['zh-TW', 'en']) },
      storage: { local: { get: (_key, cb) => cb({}) }, onChanged: { addListener() {} } },
      runtime: { getURL: (file) => file }
    },
    fetch: () => Promise.resolve({ json: () => ({}) })
  });
  await automaticPage.fsbUiLocale.boot();
  check(automaticPage.document.documentElement.getAttribute('lang') === 'zh-TW',
    "with nothing saved, an extension page opens in the first supported language from Chrome's list");

  const hostPage = freshLocale({
    location: { protocol: 'https:' },
    document: { documentElement: fakeNode({ lang: 'fr' }, ''), querySelectorAll: () => [] }
  });
  hostPage.fsbUiLocale.setOverride('ja');
  hostPage.fsbUiLocale.refresh();
  check(hostPage.document.documentElement.getAttribute('lang') === 'fr', 'content scripts leave the host page <html lang> alone');
  hostPage.fsbUiLocale.setOverride('he');
  hostPage.fsbUiLocale.refresh();
  check(hostPage.document.documentElement.getAttribute('dir') == null, 'content scripts never set dir on the host page');

  // Safari serves extension pages from safari-web-extension:, not from
  // chrome-extension:. They are extension pages all the same. Taken for a
  // content script, a page kept its own markup in the old language after the
  // picker changed it, never set <html lang>, and loaded three catalogs
  // instead of all of them.
  for (const protocol of ['safari-web-extension:', 'moz-extension:']) {
    const message = (folder) => JSON.parse(fs.readFileSync(
      path.join(root, 'extension/_locales', folder, 'messages.json'), 'utf8')).lang_follow_browser.message;
    const label = fakeNode({ 'data-i18n': 'lang_follow_browser' }, message('en'));
    const requested = [];
    const document = Object.assign(fakeDoc([label]), { documentElement: fakeNode({ lang: 'en' }, '') });
    const page = freshLocale({
      location: { protocol },
      document,
      chrome: {
        i18n: { getUILanguage: () => 'en-US', getMessage: () => '' },
        storage: {
          local: { get: (_key, cb) => cb({}), set: (_payload, cb) => cb(), remove: (_key, cb) => cb() },
          onChanged: { addListener() {} }
        },
        runtime: { getURL: (file) => file }
      },
      fetch: (url) => {
        requested.push(url);
        return Promise.resolve({ json: () => JSON.parse(fs.readFileSync(path.join(root, 'extension', url), 'utf8')) });
      }
    });
    await page.fsbUiLocale.boot();
    check(requested.length === page.fsbUiLocale.PUBLIC_LOCALES.length,
      `a ${protocol} page loads every catalog, like a chrome-extension: page`);
    await page.fsbUiLocale.saveOverride('de');
    check(message('de') !== message('en') && label.textContent === message('de'),
      `picking a language re-translates the markup of a ${protocol} page`);
    check(document.documentElement.getAttribute('lang') === 'de', `and sets <html lang> on a ${protocol} page`);
    await page.fsbUiLocale.saveOverride('ja');
    check(label.textContent === message('ja'), `and again from a language other than English on a ${protocol} page`);
    await page.fsbUiLocale.saveOverride('');
    check(label.textContent === message('en') && document.documentElement.getAttribute('lang') === 'en',
      `and back to the browser's language on a ${protocol} page`);
  }
}

asyncChecks().then(() => {
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}, (err) => {
  console.error(err);
  process.exit(1);
});
