'use strict';

/**
 * The FSB free trial in API Configuration.
 *
 * A new install opens on the trial: no key field, one model, and a block
 * that says the terms and how the trial stands. The numbers are the server's,
 * and what is left is a percentage: the page names no amount of money
 * (decision 0071), no last day and no date (decision 0086). The real page runs here
 * (tests/helpers/settings-panel-harness.js) against a server that answers what
 * a test says.
 *
 * Run: node --test tests/fsb-trial-panel.test.js
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { openPanel } = require('./helpers/settings-panel-harness');
const Trial = require('../extension/utils/fsb-trial.js');

const MODEL = Trial.CONTRACT.CHAT_MODEL;
const ID = '3f0c2a54-7b1e-4c7d-9a52-0d6f1e2b3c4d';
const DAY = 24 * 60 * 60 * 1000;
const inDays = (days) => new Date(Date.now() + days * DAY).toISOString();
// As the server answers: days and endsAt are there for released versions.
const active = (usedUsd, startedAt = inDays(-6)) => ({
  ok: true, state: 'active', usedUsd, limitUsd: 1, days: 30, startedAt, endsAt: null, pausedUntil: null
});
const TERMS = 'Complimentary Credits have limited usage. Once they are used up, add your own API key to keep going.';
const shown = (panel, id) => panel.control(id).style.display !== 'none';
const text = (panel, id) => panel.control(id).textContent;
const OWN_KEY = Object.freeze({ providerKind: 'api', modelProvider: 'openrouter', modelName: 'openai/gpt-4o', openrouterApiKey: 'sk-or-made-up' });

test('a new install opens on the free trial, with no key field and one model', async () => {
  const panel = await openPanel({});
  assert.equal(panel.control('modelProvider').value, 'fsb');
  assert.equal(shown(panel, 'fsbTrialGroup'), true, 'the trial block is shown');
  for (const id of ['xaiApiKeyGroup', 'geminiApiKeyGroup', 'openaiApiKeyGroup', 'anthropicApiKeyGroup', 'openrouterApiKeyGroup', 'lmstudioServerGroup', 'customApiGroup']) {
    assert.equal(shown(panel, id), false, id + ' is hidden');
  }
  const models = Array.from(panel.control('modelName').options, (option) => option.value);
  assert.deepEqual(models, [MODEL], 'the model list holds the trial model alone');
  assert.equal(panel.control('modelName').value, MODEL);
  assert.equal(panel.listsAskedFor(), 0, 'no provider is asked for a model list');
  assert.equal(panel.saveBarShown(), false, 'nothing waits to be saved');
});

test('the block states the terms with no amount and no number of days, and that all of it is left', async () => {
  const panel = await openPanel({});
  assert.equal(text(panel, 'fsbTrialTerms'), TERMS);
  assert.equal(text(panel, 'fsbTrialStatus'), '100% left.');
  assert.equal(panel.control('fsbTrialMeter').getAttribute('aria-valuenow'), '100');
  assert.equal(panel.control('fsbTrialLeft').style.width, '100%');

  const other = await openPanel({}, { trial: { ok: true, state: 'new', usedUsd: 0, limitUsd: 2.5, days: 14, startedAt: null, endsAt: null, pausedUntil: null } });
  assert.equal(text(other, 'fsbTrialTerms'), TERMS, 'the days the server gives released versions are shown to nobody');
  assert.equal(text(other, 'fsbTrialStatus'), '100% left.');
});

test('the page asks with the stored trial ID, and makes none of its own', async () => {
  const fresh = await openPanel({});
  assert.equal(fresh.trialAsks.length, 1);
  assert.deepEqual(fresh.trialAsks[0].headers, {}, 'no ID is stored, so none is sent');
  assert.equal('fsbTrialId' in fresh.stored, false, 'only the worker makes a trial ID');

  const panel = await openPanel({ fsbTrialId: ID });
  assert.equal(panel.trialAsks.length, 1);
  assert.equal(panel.trialAsks[0].url, Trial.URLS.status);
  assert.deepEqual(panel.trialAsks[0].headers, { Authorization: 'Bearer ' + ID });
});

test('a trial under way shows what is left, however long ago it began', async () => {
  const panel = await openPanel({ fsbTrialId: ID }, { trial: active(0.074) });
  assert.equal(text(panel, 'fsbTrialStatus'), '92% left.', 'what is left is cut, not rounded up');
  assert.equal(panel.control('fsbTrialStatus').dataset.phase, 'active');
  assert.equal(panel.control('fsbTrialMeter').getAttribute('aria-valuenow'), '92', 'the meter says what the line under it says');
  assert.equal(panel.control('fsbTrialLeft').style.width, '92%');
  assert.equal(panel.stored.fsbTrialState.state, 'active', 'the answer is stored for the bar and the mic');
  assert.equal(panel.stored.fsbTrialState.usedUsd, 0.074);

  const old = await openPanel({ fsbTrialId: ID }, { trial: active(0.074, inDays(-200)) });
  assert.equal(text(old, 'fsbTrialStatus'), '92% left.');
});

test('the percentage follows the page\'s language, which is known only after the block was first written', async () => {
  const panel = await openPanel({ fsbTrialId: ID }, { trial: active(0.27) });
  await panel.speak('de');
  const percent = new Intl.NumberFormat('de', { style: 'percent' }).format(0.73);
  assert.notEqual(percent, '73%', 'German sets a space before the sign');
  assert.equal(text(panel, 'fsbTrialStatus'), percent + ' left.');
});

test('a trial that is used up says so and points at a key of one\'s own', async () => {
  const spent = await openPanel({ fsbTrialId: ID }, { trial: { ...active(1.003), state: 'spent' } });
  assert.equal(text(spent, 'fsbTrialStatus'), 'Your Complimentary Credits are used up. Choose another provider above and add your own API key to keep going.');
  assert.equal(spent.control('fsbTrialLeft').style.width, '0%');
  assert.equal(spent.control('fsbTrialStatus').dataset.phase, 'over');
});

test('a last day that an older version stored ends nothing', async () => {
  const older = { state: 'active', usedUsd: 0.32, limitUsd: 1, days: 30, startedAt: inDays(-31), endsAt: inDays(-1), checkedAt: Date.now() - DAY, blockedUntil: null, blockedReason: null };
  const panel = await openPanel({ fsbTrialId: ID, fsbTrialState: older }, { trial: null });
  assert.equal(text(panel, 'fsbTrialStatus'), '68% left.');
  assert.equal(panel.control('fsbTrialLeft').style.width, '68%');
});

test('paused trials say what is left and that the pause passes, and name no day', async () => {
  const panel = await openPanel({ fsbTrialId: ID }, { trial: { ...active(0.32), state: 'paused', pausedUntil: inDays(5) } });
  assert.equal(text(panel, 'fsbTrialStatus'),
    '68% left. Complimentary Credits are temporarily paused. To keep going now, choose another provider above and add your own API key.');
  assert.equal(panel.control('fsbTrialStatus').dataset.phase, 'paused');
  assert.equal(panel.control('fsbTrialLeft').style.width, '68%', 'the bar still shows it');
});

test('no language gives the trial a last day, or a pause a date', () => {
  const folder = path.join(__dirname, '..', 'extension', '_locales');
  const locales = fs.readdirSync(folder).filter((name) => fs.existsSync(path.join(folder, name, 'messages.json')));
  assert.ok(locales.length >= 15, locales.join(' '));
  const holds = { panel_trial_terms: [], panel_trial_active: ['left'], panel_trial_paused: ['left'], panel_voice_trial_active: ['left'], headsup_trial_paused: [] };
  for (const locale of locales) {
    const messages = JSON.parse(fs.readFileSync(path.join(folder, locale, 'messages.json'), 'utf8'));
    for (const [key, names] of Object.entries(holds)) {
      const { message, placeholders } = messages[key];
      assert.deepEqual(Array.from(message.matchAll(/\$([A-Z]+)\$/g), (match) => match[1].toLowerCase()), names, locale + ' ' + key);
      assert.deepEqual(Object.keys(placeholders || {}), names, locale + ' ' + key);
      assert.doesNotMatch(message, /\d/, locale + ' ' + key);
    }
    assert.deepEqual(Object.keys(messages).filter((key) => /trial_(expired|new)$/.test(key)), [], locale);
  }
});

test('a server that has the trial switched off reads as not available right now', async () => {
  const panel = await openPanel({}, { trial: { ok: false, reason: 'disabled', httpStatus: 503 } });
  assert.equal(text(panel, 'fsbTrialStatus'), 'Complimentary Credits are not available right now. Try again later, or choose another provider above and add your own API key.');
});

test('a server that cannot be reached leaves the block as it was stored', async () => {
  const stored = Trial.applyStatus(null, active(0.5), Date.now());
  const panel = await openPanel({ fsbTrialId: ID, fsbTrialState: stored }, { trial: null });
  assert.equal(text(panel, 'fsbTrialStatus'), '50% left.');
  assert.deepEqual(panel.stored.fsbTrialState, stored, 'and stores nothing new');
});

test('Test Connection asks how the trial stands and sends no prompt', async () => {
  const panel = await openPanel({ fsbTrialId: ID }, { trial: active(0.25) });
  const asked = panel.trialAsks.length;
  const ok = await panel.run('checkFsbTrialConnection()');
  assert.equal(panel.trialAsks.length, asked + 1, 'it asks again, however lately the page asked');
  assert.equal(ok.ok, true);
  assert.equal(ok.provider, 'fsb');
  assert.equal(ok.model, MODEL);

  panel.trial = { ...active(1), state: 'spent' };
  const over = await panel.run('checkFsbTrialConnection()');
  assert.equal(over.ok, false);
  assert.equal(over.error, 'Your Complimentary Credits are used up. Choose another provider above and add your own API key to keep going.');

  const away = await openPanel({ fsbTrialId: ID }, { trial: null });
  const none = await away.run('checkFsbTrialConnection()');
  assert.equal(none.ok, false);
  assert.equal(none.error, 'FSB\'s server did not answer. Check your connection and try again.');
});

test('the page asks at most once a minute unless Test Connection forces it', async () => {
  const panel = await openPanel({ fsbTrialId: ID });
  assert.equal(panel.trialAsks.length, 1);
  await panel.run('refreshFsbTrial()');
  await panel.run('switchSection("api-config")');
  await panel.idle();
  assert.equal(panel.trialAsks.length, 1, 'opening the section again within the minute asks nothing');
  await panel.run('refreshFsbTrial({ force: true })');
  assert.equal(panel.trialAsks.length, 2);
});

test('an answer the worker stores after a task shows without a reload', async () => {
  const panel = await openPanel({ fsbTrialId: ID });
  await panel.writeOutside({ fsbTrialState: Trial.applyStatus(null, active(0.31), Date.now()) });
  assert.equal(text(panel, 'fsbTrialStatus'), '69% left.');
});

test('an install with a key of its own opens on its provider, and the trial is asked nothing', async () => {
  const panel = await openPanel(OWN_KEY);
  await panel.listModels();
  assert.equal(panel.control('modelProvider').value, 'openrouter');
  assert.equal(shown(panel, 'fsbTrialGroup'), false);
  assert.equal(shown(panel, 'openrouterApiKeyGroup'), true);
  assert.equal(panel.trialAsks.length, 0);
});

test('picking the trial from the list saves it with its one model', async () => {
  const panel = await openPanel(OWN_KEY);
  await panel.listModels();
  panel.set('modelProvider', 'fsb');
  await panel.idle();
  assert.equal(shown(panel, 'fsbTrialGroup'), true);
  assert.equal(shown(panel, 'openrouterApiKeyGroup'), false);
  assert.equal(panel.trialAsks.length, 1, 'the block asks as it comes up');
  await panel.save();
  assert.deepEqual(panel.toasts, ['success: Settings saved successfully']);
  assert.equal(panel.stored.modelProvider, 'fsb');
  assert.equal(panel.stored.modelName, MODEL);
  assert.equal((await panel.opened()).openrouterApiKey, OWN_KEY.openrouterApiKey, 'the saved key stays');
});

test('leaving the trial for a provider with a key saves that provider\'s own model', async () => {
  const panel = await openPanel({ openrouterApiKey: 'sk-or-made-up' });
  panel.set('modelProvider', 'openrouter');
  await panel.idle();
  await panel.listModels();
  panel.set('modelName', 'openai/gpt-4o');
  await panel.save();
  assert.equal(panel.stored.modelProvider, 'openrouter');
  assert.equal(panel.stored.modelName, 'openai/gpt-4o');
});

test('where the built-in autopilot is off the page asks the server nothing', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'extension', 'ui', 'options.js'), 'utf8');
  const body = source.slice(source.indexOf('async function refreshFsbTrial('), source.indexOf('async function checkFsbTrialConnection('));
  const guard = body.indexOf('globalThis.FsbPlatform?.caps?.builtInAI === false');
  assert.ok(guard > 0 && guard < body.indexOf('FsbTrial.status('), 'the guard comes before the status call');
});

test('while Enterprise mode holds the autopilot the page asks the server nothing, and asks once it is off', async () => {
  const stored = Trial.applyStatus(null, active(0.5), Date.now());
  const panel = await openPanel({ fsbEnterpriseMode: true, fsbTrialId: ID, fsbTrialState: stored }, { trial: active(0.6) });
  await panel.run('switchSection("api-config")');
  await panel.run('refreshFsbTrial({ force: true })');
  await panel.idle();
  assert.equal(panel.trialAsks.length, 0);
  assert.deepEqual(panel.stored.fsbTrialState, stored, 'what was stored stays');

  await panel.writeOutside({ fsbEnterpriseMode: false });
  await panel.idle();
  assert.equal(panel.trialAsks.length, 1);
  assert.equal(text(panel, 'fsbTrialStatus'), '40% left.');
});

test('the markup names the trial first, loads its module and links the privacy page', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'extension', 'ui', 'control_panel.html'), 'utf8');
  const select = html.match(/<select\b[^>]*id="modelProvider"[^>]*>[\s\S]*?<\/select>/)[0];
  const options = Array.from(select.matchAll(/<option value="([^"]*)"/g), (match) => match[1]);
  assert.equal(options[1], 'fsb', 'right after the disabled placeholder');
  assert.ok(html.indexOf('<script src="../utils/fsb-trial.js"></script>') < html.indexOf('<script src="options.js"></script>'));
  const block = html.slice(html.indexOf('id="fsbTrialGroup"'), html.indexOf('id="xaiApiKeyGroup"'));
  assert.match(block, /role="meter"/);
  // The link opens the policy at the free trial's own heading, which has to be there.
  assert.match(block, /href="https:\/\/full-selfbrowsing\.com\/privacy#free-trial"/);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'showcase', 'angular', 'src', 'app', 'pages', 'privacy', 'privacy-page.component.html'), 'utf8'),
    /<h3 id="free-trial" i18n="@@privacy\.current\.trialTitle">/);
  assert.match(block, /data-i18n="panel_trial_data"/);
});
