/**
 * Phase 275 / Plan 04 -- privacy-page.component.html source-level invariants
 * for the Anonymous Usage Telemetry section added by 275-01.
 *
 * Reads the template directly as a file (no browser, no build). Asserts the
 * presence of:
 *   - id="telemetry-disclosure" attribute (stable anchor cited by the extension
 *     control-panel link and the CWS Privacy Practices URL).
 *   - "Anonymous Usage Telemetry" string (the H2 source text).
 *   - The five collected fields and six NOT-collected categories (English
 *     source words/phrases). Translations are checked separately via the
 *     showcase-build-smoke i18nMissingTranslation invariant.
 *   - The /api/telemetry/forget curl recipe URL.
 *   - The /stats link reference.
 *   - All 24 required @@PRIVACY_TELEMETRY_* i18n markers.
 *
 * Run: node tests/showcase-privacy-page.test.js
 */

'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PRIVACY_HTML = path.join(
  ROOT,
  'showcase/angular/src/app/pages/privacy/privacy-page.component.html'
);
const PRIVACY_ARCHIVE_HTML = path.join(
  ROOT,
  'showcase/angular/src/app/pages/privacy/privacy-history-archive.component.html'
);

let passed = 0;
let failed = 0;
function check(label, cond, detail) {
  if (cond) { passed += 1; console.log(`  PASS: ${label}`); }
  else { failed += 1; console.log(`  FAIL: ${label} -- ${detail}`); }
}

console.log('--- showcase-privacy-page.test (Phase 275 / Plan 04) ---');

if (!fs.existsSync(PRIVACY_HTML)) {
  console.log(`  FAIL: privacy-page.component.html missing at ${PRIVACY_HTML}`);
  process.exit(1);
}
const html = fs.readFileSync(PRIVACY_HTML, 'utf8');
const archiveHtml = fs.existsSync(PRIVACY_ARCHIVE_HTML)
  ? fs.readFileSync(PRIVACY_ARCHIVE_HTML, 'utf8')
  : '';

// =============================================================================
// 1. Stable anchor + section heading.
// =============================================================================
check('has id="telemetry-disclosure" anchor',
  /id="telemetry-disclosure"/.test(html),
  'anchor missing; CWS Privacy Policy URL would break');
check('has "Anonymous Usage Telemetry" H2 source text',
  html.includes('Anonymous Usage Telemetry'),
  'section heading text missing');
check('has Site API capabilities disclosure',
  /Site.*API.*capabilities/.test(html) && /same-origin site.*API.*requests/.test(html) && /CSRF/.test(html),
  'site API capability disclosure missing or too vague');
check('no visible LEGAL.md reference remains',
  !/LEGAL\.md/.test(html) && !/LEGAL\.md/.test(archiveHtml),
  'LEGAL.md should not appear in live policy or visible archive copy');
check('has PhantomStream live preview disclosure',
  /Remote Dashboard.*PhantomStream.*Live Preview/.test(html) &&
    /MutationObserver/.test(html) &&
    /WebSocket/.test(html) &&
    /live-preview frames/.test(html),
  'PhantomStream live preview disclosure missing or too vague');
// The August 2026 policy states this once, as an anchored list under External
// Services, and has the PhantomStream and Background Agents sections link back
// to it instead of restating it. Assert the canonical list AND the link, so
// neither the disclosure nor the path to it can be dropped silently.
check('discloses relay non-persistence in one canonical anchored list',
  /id="relay-non-persistence"/.test(html) &&
    /none of the following is ever persisted on an .*FSB.* server/.test(html) &&
    ['page content', 'DOM', 'browsing history', 'screenshots', 'AI prompts',
     'AI responses', 'cookies', 'tokens', 'payloads'].every((f) => html.includes(f)),
  'relay non-persistence wording missing');
check('PhantomStream section links to the relay non-persistence list',
  /phantomStream[\s\S]*?href="#relay-non-persistence"/.test(html),
  'PhantomStream section no longer reaches the non-persistence disclosure');
check('discloses PhantomStream input masking',
  /maskInputs: true/.test(html) &&
    /passwords and form-control values are masked/.test(html),
  'PhantomStream input masking disclosure missing');
check('discloses PhantomStream sandboxed viewer',
  /scriptless sandbox/.test(html) &&
    /sanitizes mirrored.*DOM.*CSS/.test(html),
  'PhantomStream sandbox/sanitization disclosure missing');
check('discloses PhantomStream media-by-reference fetch behavior',
  /Media bytes do not cross the relay/.test(html) &&
    /public.*HTTPS.*asset or media URLs/.test(html) &&
    /fail-closed fetch policy/.test(html),
  'PhantomStream media-by-reference disclosure missing');

// Remote Dashboard, remote control and live preview ended with v0.9.95. The
// section keeps its disclosures as a record of how the feature worked, so it
// must open with a paragraph that says so, ahead of the description itself.
{
  const retired = (html.match(/<p i18n="@@privacy\.section\.phantomStream\.retired">([\s\S]*?)<\/p>/) || [])[1] || '';
  check('PhantomStream section opens with the retirement paragraph',
    Boolean(retired) &&
      html.indexOf('@@privacy.section.phantomStream.title') < html.indexOf('@@privacy.section.phantomStream.retired') &&
      html.indexOf('@@privacy.section.phantomStream.retired') < html.indexOf('@@privacy.section.phantomStream.body'),
    'retirement paragraph missing or not placed between the section title and its body');
  check('retirement paragraph names v0.9.95 as the last version with the feature',
    /Retired after .*v0\.9\.95/.test(retired) && /last version of .*FSB.* with .*Remote Dashboard.*, remote control, and live preview/.test(retired),
    'retirement paragraph no longer says which version was the last one');
  check('retirement paragraph says newer versions stay off the relay and clear the pairing',
    /never open the relay connection/.test(retired) && /delete the stored hash key and server address/.test(retired),
    'retirement paragraph no longer describes what newer versions do');
  check('retirement paragraph says the server only answers older installs\' pings and stores nothing',
    /keepalive pings/.test(retired) && /discards everything else they send without storing it/.test(retired),
    'retirement paragraph no longer describes what the server does with older installs');
}
for (const phrase of [
  'remote control now handled by the Sync tab',
  'only contacted when you pair a Sync session',
  'You must explicitly enable it in Options',
  'If you pair <span',
  'a relay server facilitates communication',
]) {
  check(`no present-tense claim about the retired relay: "${phrase}"`,
    !html.includes(phrase),
    'current builds have no Sync tab, pairing or server sync; word this for v0.9.95 and earlier');
}
// From v0.9.31 through v0.9.95 the service worker registered a key and opened
// the relay socket at every browser start, paired or not, so the Background
// Agents section must not say the relay was only reached after pairing.
{
  const deprecated = (html.match(/<p i18n="@@privacy\.section\.bgAgents\.deprecated">([\s\S]*?)<\/p>/) || [])[1] || '';
  check('Background Agents section does not claim the relay was only contacted after pairing',
    !/only contacted when you paired/.test(html),
    'builds from v0.9.31 through v0.9.95 connected to the relay whether or not a Sync session was paired');
  check('Background Agents section says v0.9.31 through v0.9.95 connected at every browser start',
    /From <span[^>]*>v0\.9\.31<\/span> through <span[^>]*>v0\.9\.95<\/span>/.test(deprecated) &&
      /connected to it at every browser start, whether or not you paired a Sync session/.test(deprecated),
    'bgAgents.deprecated no longer describes the unconditional relay connection');
}

// =============================================================================
// 2. Five collected fields enumerated.
// =============================================================================
// Look for the SHORT, ID-bearing source text. The plan requires UUID,
// MCP client, model, tokens, active-agent count.
const COLLECTED_CHECKS = [
  // UUID + chrome.storage.local key fsbInstallUuid
  ['fsbInstallUuid storage key', /fsbInstallUuid/],
  // chrome.storage.local location
  ['chrome.storage.local reference', /chrome\.storage\.local/],
  // MCP client allowlist mention (clients are wrapped in <span [attr.translate]="'no'">)
  ['MCP client name mention', /MCP/],
  ['Claude Code allowlist entry', /Claude Code/],
  ['Cursor allowlist entry', />Cursor</],
  ['Codex allowlist entry', />Codex</],
  // Model name examples
  ['grok-4-fast model example', /grok-4-fast/],
  ['claude-opus-4 model example', /claude-opus-4/],
  // Token counts
  ['input\\/output token counts', /input\/output token counts/i],
  // Active-agent count
  ['active FSB agents on your install', /active.*FSB.*agents on your install/i],
];
for (const [label, re] of COLLECTED_CHECKS) {
  check(`collected field: ${label}`, re.test(html), `pattern ${re} not found`);
}

// =============================================================================
// 3. Six NOT-collected categories enumerated.
// =============================================================================
// The bullets sit under @@PRIVACY_TELEMETRY_NOT_COLLECT_*. The English source
// terms are URLs, prompts, DOM, IP, names, emails — each must be present
// inside the privacy template.
const NOT_COLLECTED_CHECKS = [
  ['URLs / hostnames / browsing history bullet', /hostnames, or browsing history/i],
  ['Prompts / instructions bullet', /Prompts, instructions, task descriptions/i],
  ['DOM / screenshots / page content / site API payloads bullet', /screenshots, page content, site.*API.*payloads/i],
  ['Plaintext IP addresses bullet', /Plaintext.*IP.*addresses/i],
  ['Names / usernames / account handles bullet', /Names, usernames, account handles/i],
  ['Email addresses / phone numbers bullet', /Email addresses, phone numbers/i],
];
for (const [label, re] of NOT_COLLECTED_CHECKS) {
  check(`not-collected category: ${label}`, re.test(html), `pattern ${re} not found`);
}

// =============================================================================
// 4. GDPR Article 17 curl recipe + /stats link.
// =============================================================================
check('curl recipe references /api/telemetry/forget',
  /\/api\/telemetry\/forget/.test(html),
  'erasure endpoint reference missing');
check('curl recipe references full-selfbrowsing.com host',
  /full-selfbrowsing\.com\/api\/telemetry\/forget/.test(html),
  'fully-qualified erasure endpoint URL missing');
check('install_uuid POST body parameter present',
  /install_uuid/.test(html),
  'install_uuid body key missing in curl recipe');
check('aggregated metrics link to /stats',
  /<a\s+routerLink="\/stats"[^>]*>\/stats<\/a>/.test(html),
  'link to /stats missing');
check('GDPR Article 17 attribution',
  /GDPR.*Article 17/i.test(html),
  'GDPR Article 17 attribution missing');

// =============================================================================
// 5. Limited Use verbatim phrasing.
// =============================================================================
// The verbatim clause must appear verbatim (no paraphrasing).
const LIMITED_USE_PHRASES = [
  'never sold',
  'never shared with third parties',
  'never used for advertising',
  'never used to train any machine-learning models',
  "Chrome Web Store",
  "Limited Use",
];
for (const phrase of LIMITED_USE_PHRASES) {
  check(`Limited Use verbatim clause: "${phrase}"`,
    html.includes(phrase),
    'CWS-compliant phrasing required by spec; paraphrasing is forbidden');
}

// =============================================================================
// 6. All 24 required i18n markers (anchor IDs from plan).
// =============================================================================
const REQUIRED_IDS = [
  'PRIVACY_TELEMETRY_HEADING',
  'PRIVACY_TELEMETRY_COLLECT_HEADING',
  'PRIVACY_TELEMETRY_COLLECT_UUID',
  'PRIVACY_TELEMETRY_COLLECT_MCP_CLIENT',
  'PRIVACY_TELEMETRY_COLLECT_MODEL',
  'PRIVACY_TELEMETRY_COLLECT_TOKENS',
  'PRIVACY_TELEMETRY_COLLECT_AGENTS',
  'PRIVACY_TELEMETRY_NOT_COLLECT_HEADING',
  'PRIVACY_TELEMETRY_NOT_COLLECT_URLS',
  'PRIVACY_TELEMETRY_NOT_COLLECT_PROMPTS',
  'PRIVACY_TELEMETRY_NOT_COLLECT_DOM',
  'PRIVACY_TELEMETRY_NOT_COLLECT_IP',
  'PRIVACY_TELEMETRY_NOT_COLLECT_NAMES',
  'PRIVACY_TELEMETRY_NOT_COLLECT_EMAILS',
  'PRIVACY_TELEMETRY_RETENTION_HEADING',
  'PRIVACY_TELEMETRY_RETENTION_TEXT',
  'PRIVACY_TELEMETRY_OPTOUT_HEADING',
  'PRIVACY_TELEMETRY_OPTOUT_TEXT',
  'PRIVACY_TELEMETRY_ERASE_HEADING',
  'PRIVACY_TELEMETRY_ERASE_TEXT',
  'PRIVACY_TELEMETRY_LIMITED_USE_HEADING',
  'PRIVACY_TELEMETRY_LIMITED_USE_TEXT',
  'PRIVACY_TELEMETRY_AGGREGATED_HEADING',
  'PRIVACY_TELEMETRY_AGGREGATED_TEXT',
];
for (const id of REQUIRED_IDS) {
  check(`i18n marker @@${id} present`,
    html.includes(`@@${id}`),
    'marker missing; build with i18nMissingTranslation: error will fail');
}

// =============================================================================
// 8. Phase 68 (68-10, D-07, AUTO-01): the opt-in Jev fast mode disclosure.
//    Every sent and never-sent claim is scoped to what fast mode sends to
//    FSB's server (sync issue 1), the section opens no claim that TypeSafe
//    keeps nothing, and a separate fast-mode Limited Use statement opens with
//    an affirmative compliance sentence (sync issue 3). The page section and
//    the Advanced Settings card are both checked against the one fact list,
//    tests/fixtures/jev-fast-disclosure-facts.js (68-12, M-68-11).
// =============================================================================
const FACTS = require('./fixtures/jev-fast-disclosure-facts.js');
const CONTROL_PANEL_HTML = path.join(ROOT, 'extension/ui/control_panel.html');
const controlPanelHtml = fs.existsSync(CONTROL_PANEL_HTML)
  ? fs.readFileSync(CONTROL_PANEL_HTML, 'utf8')
  : '';

// The rendered text of an English template fragment. Inline translate="no"
// name wrappers are dropped without a gap first (a reader sees "FSB's
// server", not "FSB 's server"), then the shared textOf() strips the rest.
function pageText(fragment) {
  return FACTS.textOf(String(fragment || '')
    .replace(/<span \[attr\.translate\]="'no'">([^<]*)<\/span>/g, '$1'));
}
// The inner HTML of the element carrying i18n="@@<id>", or '' when absent.
function unitHtml(id) {
  const re = new RegExp(`<(\\w+)[^>]*\\si18n="@@${id.replace(/\./g, '\\.')}"[^>]*>([\\s\\S]*?)</\\1>`);
  const m = html.match(re);
  return m ? m[2] : '';
}
function unitIdsWithPrefix(prefix) {
  return [...html.matchAll(/\si18n="@@([^"|]+)/g)].map((m) => m[1]).filter((id) => id.startsWith(prefix));
}

const jevStart = html.indexOf('id="jev-fast-mode"');
const jevH2Start = jevStart >= 0 ? html.lastIndexOf('<h2', jevStart) : -1;
const jevNextH2 = jevStart >= 0 ? html.indexOf('<h2', jevStart) : -1;
const jevSectionHtml = jevH2Start >= 0 && jevNextH2 > jevH2Start ? html.slice(jevH2Start, jevNextH2) : '';
const jevSectionText = pageText(jevSectionHtml);

check('has exactly one id="jev-fast-mode" anchor',
  (html.match(/id="jev-fast-mode"/g) || []).length === 1,
  'the fast-mode section anchor is missing or repeated');
check('the fast-mode heading is an h2 with @@privacy.section.jevFastMode.title',
  /<h2 (?:data-depth-anchor="\d+" )?id="jev-fast-mode" i18n="@@privacy\.section\.jevFastMode\.title">/.test(html),
  'the jev-fast-mode h2 must carry the title unit');
check('the fast-mode section comes right after External Services',
  html.indexOf('@@privacy.section.external.title') >= 0 &&
    html.indexOf('@@privacy.section.external.title') < jevStart &&
    jevStart < html.indexOf('@@privacy.section.localService.title'),
  'section must sit between External Services and the Local Agent Service section');
for (const phrase of ['TypeSafe AI', 'full-selfbrowsing.com', 'OpenRouter', '7 days', '365 days',
  'query string', 'off by default', 'Advanced Settings']) {
  check(`fast-mode section mentions "${phrase}"`,
    jevSectionText.toLowerCase().includes(phrase.toLowerCase()),
    `"${phrase}" missing from the fast-mode section`);
}
const notSentTitle = jevSectionHtml.indexOf('@@privacy.section.jevFastMode.notSent.title');
const notSentList = notSentTitle >= 0
  ? jevSectionHtml.slice(notSentTitle, jevSectionHtml.indexOf('</ul>', notSentTitle))
  : '';
check('the never-sent list names passwords and typed text',
  /<ul>/.test(notSentList) && /passwords/i.test(pageText(notSentList)) && /typed/i.test(pageText(notSentList)),
  'the never-sent list must name passwords and anything typed');
check("the never-sent heading is scoped to FSB's server",
  /never sent to FSB's server/i.test(pageText(unitHtml('privacy.section.jevFastMode.notSent.title'))),
  "the never-sent list must say it describes what is never sent to FSB's server");
check('the section says fast mode does not change what goes to the chosen AI provider',
  /does not change what[^.]*AI provider you chose/i.test(pageText(unitHtml('privacy.section.jevFastMode.scope'))),
  'scope sentence missing (sync issue 1)');

const limitedUseBody = unitHtml('privacy.section.jevFastMode.limitedUse.body');
const limitedUseText = pageText(limitedUseBody);
check('separate @@privacy.section.jevFastMode.limitedUse.body unit exists',
  (html.match(/@@privacy\.section\.jevFastMode\.limitedUse\.body/g) || []).length === 1 && limitedUseText.length > 0,
  'the fast-mode Limited Use statement is missing');
check('fast-mode Limited Use statement names Limited Use and the Chrome Web Store',
  limitedUseText.includes('Limited Use') && limitedUseText.includes('Chrome Web Store'),
  'Limited Use statement must name the Chrome Web Store and Limited Use');
check('fast-mode Limited Use body matches /(complies with|adheres to)/i (affirmative compliance)',
  /(complies with|adheres to)/i.test(limitedUseText),
  'the statement must affirmatively say FSB complies (sync issue 3)');
check('fast-mode Limited Use statement opens with the affirmative compliance sentence',
  /^FSB's use of information received through fast mode complies with the Chrome Web Store User Data Policy, including the Limited Use requirements\./.test(limitedUseText),
  'the first sentence must be the D-07 compliance sentence');

const jevUnitIds = unitIdsWithPrefix('privacy.section.jevFastMode.');
check('the fast-mode section has separate units for intro, control, scope, lists, recipients, retention and terms',
  ['title', 'intro', 'control', 'calibration', 'scope', 'sent.title', 'notSent.title', 'secrets',
    'recipients', 'retention', 'typesafe', 'openrouter', 'limitedUse.title', 'limitedUse.body']
    .every((suffix) => jevUnitIds.includes(`privacy.section.jevFastMode.${suffix}`)),
  `units found: ${jevUnitIds.join(', ')}`);
const neverReadsHits = jevUnitIds.filter((id) => {
  const text = pageText(unitHtml(id));
  return /FSB never reads/i.test(text) || /\bnever reads?\b/i.test(text);
});
check('no fast-mode unit says FSB never reads (sync issue 1)',
  neverReadsHits.length === 0,
  `units: ${neverReadsHits.join(', ')}`);

const external6 = pageText(unitHtml('privacy.section.external.li.6'));
check('External Services has @@privacy.section.external.li.6 about fast mode',
  /fast mode/i.test(external6),
  'External Services must carry a fast-mode bullet');

const tldrHtml = unitHtml('privacy.tldr.body');
check('TLDR no longer carries the unqualified "no browsing data is collected by FSB servers." sentence',
  tldrHtml.length > 0 &&
    !/no browsing data is collected by (?:<span[^>]*>)?FSB(?:<\/span>)? servers\./.test(tldrHtml),
  'the TLDR must qualify the no-browsing-data claim for fast mode');
check('TLDR mentions fast mode',
  /fast mode/i.test(pageText(tldrHtml)),
  'the TLDR must mention the opt-in fast mode');
check('TLDR no longer says the telemetry is the only data that leaves for FSB without a fast-mode qualifier',
  /apart from fast mode/i.test(pageText(tldrHtml)),
  'the "only data that ever leaves" sentence must be qualified');
const updatedHtml = unitHtml('privacy.header.updated');
check('header Last updated moved off September 29, 2026',
  /Last updated:/.test(updatedHtml) && !updatedHtml.includes('September 29, 2026'),
  `header says: ${updatedHtml}`);

const pageSentences = pageText(html).split(/(?<=\.)\s+/);
const typesafeRetention = pageSentences.filter((s) =>
  /TypeSafe[^.]*\b(does not|doesn't|never)\s+(retain|store|keep)/i.test(s));
check('no sentence claims TypeSafe does not retain, store or keep requests',
  typesafeRetention.length === 0 &&
    !/TypeSafe[^.]*\b(does not|doesn't|never)\s+(retain|store|keep)/i.test(html),
  typesafeRetention.join(' | '));
check('TypeSafe terms are stated as TypeSafe states them, with its retention wording',
  /TypeSafe AI states/i.test(pageText(unitHtml('privacy.section.jevFastMode.typesafe'))) &&
    /as long as reasonably necessary/i.test(pageText(unitHtml('privacy.section.jevFastMode.typesafe'))),
  'TypeSafe terms sentence missing');

// Alignment with the shared fact list (warning-proof for M-68-11).
const cardStart = controlPanelHtml.indexOf('id="fsbJevFastModeCard"');
const cardEnd = controlPanelHtml.indexOf('<!-- /fsbJevFastModeCard -->');
const cardText = cardStart >= 0 && cardEnd > cardStart
  ? FACTS.textOf(controlPanelHtml.slice(cardStart, cardEnd))
  : '';
const sectionLower = jevSectionText.toLowerCase();
const cardLower = cardText.toLowerCase();
const missingOnPage = [...FACTS.SHARED_PHRASES, ...FACTS.PAGE_ONLY_PHRASES]
  .filter((phrase) => !sectionLower.includes(phrase.toLowerCase()));
check('the fast-mode section contains every SHARED_PHRASES and PAGE_ONLY_PHRASES entry',
  jevSectionText.length > 0 && missingOnPage.length === 0,
  `missing: ${missingOnPage.join(' | ')}`);
const missingOnCard = FACTS.SHARED_PHRASES.filter((phrase) => !cardLower.includes(phrase.toLowerCase()));
check('the control_panel.html card contains every SHARED_PHRASES entry',
  cardText.length > 0 && missingOnCard.length === 0,
  `missing: ${missingOnCard.join(' | ')}`);
const forbiddenOnPage = FACTS.FORBIDDEN_PATTERNS.filter((re) => re.test(jevSectionText));
check('the fast-mode section matches no FORBIDDEN_PATTERNS entry',
  jevSectionText.length > 0 && forbiddenOnPage.length === 0,
  `matched: ${forbiddenOnPage.map(String).join(' | ')}`);
const forbiddenOnCard = FACTS.FORBIDDEN_PATTERNS.filter((re) => re.test(cardText));
check('the control_panel.html card matches no FORBIDDEN_PATTERNS entry',
  cardText.length > 0 && forbiddenOnCard.length === 0,
  `matched: ${forbiddenOnCard.map(String).join(' | ')}`);

// The date under the heading and the dateModified the page's structured data reports
// are written in two places; a policy change that updates one must update the other.
{
  const componentTs = fs.readFileSync(
    path.join(ROOT, 'showcase/angular/src/app/pages/privacy/privacy-page.component.ts'), 'utf8');
  const visible = (html.match(/i18n="@@privacy\.header\.updated">Last updated: ([A-Z][a-z]+ \d{1,2}, \d{4})</) || [])[1];
  const declared = (componentTs.match(/const PRIVACY_LAST_UPDATED = '(\d{4}-\d{2}-\d{2})';/) || [])[1];
  check('visible "Last updated" date found', Boolean(visible), 'privacy.header.updated line not found');
  check('PRIVACY_LAST_UPDATED constant found', Boolean(declared), 'constant missing from privacy-page.component.ts');
  const parsed = visible ? new Date(`${visible} UTC`) : null;
  const iso = parsed && !Number.isNaN(parsed.getTime()) ? parsed.toISOString().slice(0, 10) : null;
  check('structured-data dateModified matches the visible "Last updated" date',
    Boolean(iso) && iso === declared,
    `page shows ${visible} (${iso}), PRIVACY_LAST_UPDATED is ${declared}`);
  check('privacy page emits page-level structured data',
    componentTs.includes("this.pageJsonLd.set('privacy-page'") && componentTs.includes('dateModified: PRIVACY_LAST_UPDATED'),
    'WebPage JSON-LD with dateModified missing');
}

// =============================================================================
// 7. The September 29, 2026 policy is the first Policy History entry. The
//    "september" id already holds the September 28 text, so this entry uses
//    "september29". Its body is one i18n unit, so it must not nest markers.
// =============================================================================
const SEP29_SUMMARY = '@@privacy.archive.september29.summary';
const SEP29_BODY = '@@privacy.archive.september29.body';
const SEP28_SUMMARY = '@@privacy.archive.september.summary';
check('archive has the September 29 summary unit',
  archiveHtml.includes(SEP29_SUMMARY),
  `${SEP29_SUMMARY} missing from the archive`);
check('archive has the September 29 body unit',
  archiveHtml.includes(SEP29_BODY),
  `${SEP29_BODY} missing from the archive`);
check('the September 29 entry is the first Policy History entry',
  archiveHtml.indexOf('<details class="policy-version">') === 0 &&
    archiveHtml.indexOf(SEP29_SUMMARY) >= 0 &&
    archiveHtml.indexOf(SEP28_SUMMARY) > archiveHtml.indexOf(SEP29_BODY) &&
    archiveHtml.indexOf('<details class="policy-version">', 1) > archiveHtml.indexOf(SEP29_BODY),
  'the september29 entry must open the archive, ahead of the september entry');
const sep29Start = archiveHtml.indexOf(SEP29_BODY);
const sep29End = archiveHtml.indexOf('</details>', sep29Start);
const sep29Body = sep29Start >= 0 && sep29End > sep29Start ? archiveHtml.slice(sep29Start, sep29End) : '';
check('the September 29 archive note names September 29, 2026',
  /<p class="archive-note">[^<]*September 29, 2026[^<]*<\/p>/.test(sep29Body),
  'archive note must say the text stood from September 29, 2026');
check('the September 29 archive note names the November 30, 2026 update that replaced it',
  /<p class="archive-note">[^<]*before the November 30, 2026 update\.<\/p>/.test(sep29Body),
  'the archive note must name the update that followed the archived text');
check('the September 29 archive keeps the earlier native-host registration sentence',
  sep29Body.includes('is registered only by an explicit action you take, by running <code [attr.translate]="\'no\'">fsb-mcp-server install --native-host</code>'),
  'the archived body must hold the September 29 wording of the registration bullet');
check('the September 29 archive carries no nested i18n markers',
  !/\si18n="/.test(sep29Body.slice(sep29Body.indexOf('>') + 1)),
  'archive bodies are one unit; nested i18n attributes break extraction');

// =============================================================================
// 8. The live registration bullet: the host is registered only by running
//    fsb-mcp-server install, the local server never registers it, the
//    extension cannot install it, and each registration names one origin.
// =============================================================================
{
  const li1 = (html.match(/<li i18n="@@privacy\.section\.localService\.li\.1">([\s\S]*?)<\/li>/) || [])[1] || '';
  const text = li1.replace(/<[^>]+>/g, '');
  check('registration bullet found', Boolean(li1), 'privacy.section.localService.li.1 missing');
  check('registration happens only when the user runs fsb-mcp-server install',
    /registered only when you run fsb-mcp-server install\b/.test(text),
    'the bullet must tie registration to running the install command');
  check('the local server only refreshes an already registered host',
    /only refreshes a host you have already registered and never registers one/.test(text),
    'the bullet must say server start never registers the host');
  check('the extension cannot install the host',
    text.includes('The extension cannot install it'),
    'the bullet must say the extension cannot install the host');
  check('each registration names one permitted extension origin, in browsers where FSB is installed',
    text.includes('each registration names one permitted extension origin') &&
      /in each browser where FSB is installed/.test(text),
    'the bullet must keep the one-origin and per-browser statements');
  check('the bullet names the opt-out and removal commands',
    text.includes('--no-native-host') && text.includes('fsb-mcp-server uninstall --native-host'),
    'the bullet must say how to skip and how to remove the host');
}

// =============================================================================
// 9. Logins, one-time codes and cards live in FSB's own vault: a KeePass
//    database (KDBX 4) inside the extension, on this device, locked with a
//    PIN. The policy says where it is kept, how it is locked, what leaves it
//    (only the metadata agents see), how export, import and the conversion
//    of the old vault work, what the read guard covers and what it does not,
//    and that FSB approves every card fill. Nothing may still describe the
//    password manager connection this vault replaced; its name is kept out
//    of the page and of every catalog by tests/vault-no-onepassword.test.js.
// =============================================================================
{
  const unit = (id) => ((html.match(new RegExp(`i18n="@@privacy\\.section\\.${id.replace(/\./g, '\\.')}">([\\s\\S]*?)</(?:li|p|h2)>`)) || [])[1] || '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ');
  check('the Your FSB Vault section has its stable anchor',
    /<h2 data-depth-anchor="\d+" id="vault" i18n="@@privacy\.section\.vault\.title">Your <span[^>]*>FSB<\/span> Vault<\/h2>/.test(html),
    'the vault section needs id="vault" on its heading');
  const vaultIds = [...html.matchAll(/i18n="@@privacy\.section\.(vault\.[a-z0-9.]+)"/g)].map((m) => m[1]);
  check('the vault section is built from vault.* units: title, body and its list',
    vaultIds[0] === 'vault.title' && vaultIds[1] === 'vault.body' &&
      vaultIds.slice(2).every((id, i) => id === `vault.li.${i + 1}`) && vaultIds.length >= 8,
    `vault units in order: ${vaultIds.join(', ')}`);
  check('the Data Storage bullet points readers to the vault section',
    unit('dataStorage.li.2').includes('one encrypted vault on this device, described under Your FSB Vault below'),
    'dataStorage.li.2 should name the vault section');
  check('every section heading keeps its rail position in order',
    [...html.matchAll(/<h2 data-depth-anchor="(\d+)"/g)].every((m, i) => Number(m[1]) === i),
    'data-depth-anchor values must run 0, 1, 2, ... in page order');

  const body = unit('vault.body');
  check('the vault lives on this device, needs no other app, and is a KDBX 4 KeePass database',
    body.includes('on this device') && body.includes('needs no other app or account') &&
      body.includes('KeePass database (KDBX 4)') && body.includes('KeePassXC'),
    'vault.body must say where the vault lives and that it is KeePassXC-compatible');
  check('the vault body says the first save asks for a PIN',
    body.includes('the first time you save something, FSB asks you to choose a PIN'),
    'vault.body must say there is nothing to set up');
  const li1 = unit('vault.li.1');
  check('the vault is encrypted with AES-256 under a random key locked by the PIN through Argon2id, in IndexedDB',
    li1.includes('AES-256') && li1.includes('random key') && li1.includes('Argon2id') &&
      li1.includes('IndexedDB') && li1.includes('two previous versions'),
    'vault.li.1 must describe the key hierarchy and where the file is kept');
  const li2 = unit('vault.li.2');
  check('the PIN is asked once per browser session, the key sits in chrome.storage.session, and the idle lock is off by default',
    li2.includes('once per browser session') && li2.includes('chrome.storage.session') &&
      li2.includes('press Lock') && li2.includes('off unless you choose a time'),
    'vault.li.2 must describe unlocking, what locks it, and the optional idle lock');
  const li3 = unit('vault.li.3');
  check('the PIN limits are stated honestly',
    li3.includes('6 or 8 digits') && li3.includes('cannot fully protect the vault') &&
      li3.includes('copies your browser profile') && li3.includes('never wiped'),
    'vault.li.3 must say what a PIN does not protect against');
  const li4 = unit('vault.li.4');
  // Filled values reach the page and exports leave as files, so the
  // sentence names both before what agents see (no "only when an agent
  // asks": autopilot's sign-in fills without one asking).
  check('the vault does not sync and nothing of it goes to FSB servers',
    li4.includes('stays on this device') && li4.includes('does not sync') &&
      li4.includes("sends no part of it to FSB's servers") &&
      li4.includes('Apart from the values FSB fills into pages and the files you export') &&
      li4.includes('the only vault details that leave the extension are the ones agents see') && !li4.includes('only when an agent asks'),
    'vault.li.4 must say the vault is never synced or sent, apart from fills, exports and what agents see');
  const li5 = unit('vault.li.5');
  check('an export is a .kdbx file with its own password, made after the PIN, and FSB keeps neither',
    li5.includes('.kdbx') && li5.includes('password of its own') && li5.includes('at least 14 characters') &&
      li5.includes('asks for your PIN before each export') && li5.includes('keeps neither the password nor the file'),
    'vault.li.5 must describe how exports are protected');
  const li6 = unit('vault.li.6');
  check('an import opens a .kdbx file on this device, keeps all of it, and lets you choose the groups agents use',
    li6.includes('.kdbx') && li6.includes('on this device') && li6.includes('notes and attachments') &&
      li6.includes('keeps neither the password nor the file itself') && li6.includes('which of its groups agents may use'),
    'vault.li.6 must describe what an import stores and who can use it');
  const li7 = unit('vault.li.7');
  // The Vault page shows a password or a card number; it has no Show
  // button for a security code.
  check('showing a saved secret needs the PIN again and never copies it',
    li7.includes('showing a saved password or card number') && !li7.includes('security code') &&
      li7.includes('asks for your PIN again') && li7.includes('about 10 seconds') && li7.includes('never copied to the clipboard'),
    'vault.li.7 must describe the Vault page reveal');
  const li8 = unit('vault.li.8');
  check('FSB cannot recover a forgotten PIN, and deletes reach the earlier versions after two saves',
    li8.includes('cannot recover a forgotten PIN') && li8.includes('earlier versions included') &&
      li8.includes('after two more saves') && li8.includes('history'),
    'vault.li.8 must say what reset, delete and edits leave behind');
  const conversion = unit('vault.li.9');
  check('the old vault converts with its PIN kept, and its entries are erased only once the new vault holds them',
    conversion.includes('v0.9.95 or earlier') && conversion.includes('keeps that PIN') &&
      conversion.includes('if the old vault had no PIN, when you set up the new one') &&
      conversion.includes('chrome.storage.local') && conversion.includes('holds every one of them') &&
      conversion.includes('cannot be read stay where they were'),
    'vault.li.9 must describe the conversion of the old vault');
  const leftover = unit('vault.li.10');
  check('the old vault may have left copies that put a kept PIN at risk',
    leftover.includes('may have left copies') && leftover.includes('would also open a vault that still uses it') &&
      leftover.includes('choose a new PIN'),
    'vault.li.10 must warn about the old vault\'s leftover copies');

  check('the logins section is Saved Logins',
    unit('autoPasswords.title') === 'Saved Logins',
    'autoPasswords.title must read Saved Logins');
  const logins1 = unit('autoPasswords.li.1');
  check('an https login is never filled on an http page, and FSB-saved logins fill their own host only',
    logins1.includes('never filled on an http page') && logins1.includes('on that host alone unless you allow its subdomains'),
    'the logins section must keep the https and host rules');
  const logins4 = unit('autoPasswords.li.4');
  check('passwords and one-time codes never reach an MCP client, and hidden groups are never listed',
    logins4.includes('never to an MCP client') && logins4.includes("title, site, username and group") &&
      logins4.includes('turned off for agents') && logins4.includes('never listed or filled'),
    'the logins section must say what agents see and what they never get');
  check('a typed login is saved only with Save to FSB vault on, and the first save asks for a PIN',
    unit('autoPasswords.li.5').includes('only if you leave Save to FSB vault on') &&
      unit('autoPasswords.li.5').includes('first save asks you to choose a PIN'),
    'the logins section must describe the typed-login save');
  check('one-time codes are made inside the extension from the otp key, which stays in the vault',
    unit('autoPasswords.li.6').includes('computed inside the extension') && unit('autoPasswords.li.6').includes('otp') &&
      unit('autoPasswords.li.6').includes('the key stays in the vault'),
    'the logins section must say where one-time codes are made');
  const guard = unit('autoPasswords.li.7');
  // The read guard decides by value: FSB removes what it filled from every
  // tool result and screenshot, whichever field holds it, so a page that
  // swaps or unmasks the field changes nothing. These pins followed the
  // earlier node-tracking wording until that guard was retired, the
  // 30-minute limit until values were kept while the tab showed them, and
  // that until a page that took a value away and showed it again (Back, a
  // checkout step) got it back in clear: values are now kept until the tab
  // closes or the vault is reset, and screenshots dot them only on pages of
  // the origin they were filled on, where FSB sends them. A short value is
  // hidden where it stands alone, not inside longer text a script writes,
  // and screenshots dot page text too.
  check('the read guard is described as built: removal by value from results and screenshots, the short-value limit, and [hidden]',
    guard.includes('removes every value it filled from what its tools return and from screenshots it takes, by matching the value itself') &&
      guard.includes('(a security code or short PIN only where it stands alone, not inside longer text)') && guard.includes('[hidden]') &&
      guard.includes('get_attribute') && guard.includes('execute_js results') && guard.includes('the change report an MCP tool returns') &&
      guard.includes('whichever field holds the value by then'),
    'autoPasswords.li.7 must say what the read guard covers');
  check('screenshots dot those fields for the capture only, attribute writes are refused, the values stay in memory, and the sheet guard holds',
    guard.includes('fields and page text holding one, on pages of the same origin as the one it was filled on, are drawn as dots and put back right after') &&
      guard.includes('cannot change the type, style or value attribute of such a field') &&
      guard.includes('kept only in memory, until the tab closes or you reset the vault') &&
      !guard.includes('30 minutes') && !guard.includes('still shows them') &&
      guard.includes('cannot click, type or take screenshots'),
    'autoPasswords.li.7 must describe screenshots, attribute writes, how long the values are kept, and the sheet guard');
  check('the read guard names what it cannot stop: the page and its scripts, and transformed values',
    guard.includes('The page and its scripts can still read what is typed into it') &&
      guard.includes('a script could transform a value before returning it') &&
      !guard.includes('does not yet check') && !guard.includes('until the field is emptied or another page loads'),
    'autoPasswords.li.7 must name the limits that remain, and no longer call execute_js unchecked');
  check('the first saved login turns on Enable Auto-Login once',
    unit('autoPasswords.li.8').includes('turns on Enable Auto-Login') && unit('autoPasswords.li.8').includes('only once for each vault') &&
      unit('autoPasswords.li.8').includes('Saving or importing your first login, or moving one over from the old vault'),
    'the logins section must disclose the switch the first save turns on');

  check('the cards section is Saved Payment Cards',
    unit('paymentMethods.title') === 'Saved Payment Cards',
    'paymentMethods.title must read Saved Payment Cards');
  check('cards fill only on https pages',
    unit('paymentMethods.li.1').includes('only on https pages'),
    'the cards section must keep the https-only rule');
  check('agents see the expiry month and year, never the number or security code',
    unit('paymentMethods.li.4').includes('expiry month and year') && unit('paymentMethods.li.4').includes('never its number or security code') &&
      !/expiry are never included/.test(unit('paymentMethods.li.2')),
    'the cards section must say what agents see about a card');
  const approval = unit('paymentMethods.li.5');
  check('FSB approves every card fill, on the page for MCP and in the side panel for autopilot',
    approval.includes('nothing is filled until you approve') && approval.includes('use_payment_method') &&
      approval.includes('asks on the page') && approval.includes("side panel") &&
      approval.includes('nothing is filled while the side panel is closed'),
    'the cards section must say who asks before a card is filled');
  check('the security code is optional and encrypted with the card',
    unit('paymentMethods.li.6').includes('is optional') && unit('paymentMethods.li.6').includes('encrypted in the vault'),
    'the cards section must say the CVV is optional');
  check('the first saved card turns on Enable Saved Payment Methods once',
    unit('paymentMethods.li.7').includes('turns on Enable Saved Payment Methods') && unit('paymentMethods.li.7').includes('no saved card is listed or filled') &&
      unit('paymentMethods.li.7').includes('Saving or importing your first card, or moving one over from the old vault'),
    'the cards section must disclose the switch the first card turns on');

  check('the External Services list documents fast mode instead of an external vault',
    /fast mode/i.test(pageText(unitHtml('privacy.section.external.li.6'))),
    'external.li.6 must describe fast mode');
  check('the local service records no longer mention a vault settings file',
    !/settings file/.test(unit('localService.li.5')),
    'localService.li.5 must list only the operational records');
  for (const removed of ['service account', 'service-account',
    'credential manager', 'payment-method vault', 'vault-derived key', 'PBKDF2', 'shows no prompt of its own']) {
    check(`the current policy says nothing of "${removed}"`,
      !html.toLowerCase().includes(removed.toLowerCase()),
      `"${removed}" describes a vault FSB no longer has`);
  }
}

// Policy History: the newest entry keeps the text the latest update replaced, so
// its note must name the date the page now shows. Entry ids are unit ids and
// must stay unique.
{
  const visible = (html.match(/i18n="@@privacy\.header\.updated">Last updated: ([A-Z][a-z]+ \d{1,2}, \d{4})</) || [])[1];
  const newest = archiveHtml.slice(0, archiveHtml.indexOf('</details>'));
  const ids = [...archiveHtml.matchAll(/i18n="@@privacy\.archive\.([A-Za-z0-9]+)\.summary"/g)].map((m) => m[1]);
  check('Policy History entries have unique ids',
    ids.length > 0 && new Set(ids).size === ids.length &&
      ids.every((id) => archiveHtml.includes(`i18n="@@privacy.archive.${id}.body"`)),
    `archive ids: ${ids.join(', ')}`);
  check('newest Policy History entry archives the text replaced by the current update',
    Boolean(visible) && newest.includes(`before the ${visible} update.</p>`),
    `newest archive note does not end "before the ${visible} update."`);
  const sep29Start = archiveHtml.indexOf('i18n="@@privacy.archive.september29.body"');
  const sep29 = sep29Start === -1 ? '' : archiveHtml.slice(sep29Start, archiveHtml.indexOf('</details>', sep29Start));
  check('September 29, 2026 archive keeps the Remote Dashboard wording it was written with',
    sep29.includes('as it stood from September 29, 2026, before the November 30, 2026 update.') &&
      sep29.includes('remote control now handled by the Sync tab') &&
      sep29.includes('Region (city-level) metric') &&
      !/ i18n="/.test(sep29) && !/ id="/.test(sep29),
    'september29 archive body missing, altered, or still carrying live-page ids');
}

console.log(`\n=== showcase-privacy-page.test results: ${passed} passed, ${failed} failed ===`);
if (failed > 0) process.exit(1);
process.exit(0);
