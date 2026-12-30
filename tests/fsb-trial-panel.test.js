'use strict';

/**
 * The FSB free trial in API Configuration.
 *
 * A new install opens on the trial: no key field, one model, and a block
 * that says how long the trial lasts and how it stands. The numbers are the
 * server's, and what is left is a percentage and a number of days: the page
 * names no amount of money (decision 0071). The real page runs here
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
const date = (iso) => new Intl.DateTimeFormat('en', { dateStyle: 'medium' }).format(new Date(iso));
const dateAndTime = (iso) => new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
const active = (usedUsd, endsAt) => ({
  ok: true, state: 'active', usedUsd, limitUsd: 1, days: 30, startedAt: inDays(-6), endsAt, pausedUntil: null
});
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

test('the block states the terms with the server\'s days and no amount, and that the trial has not begun', async () => {
  const panel = await openPanel({});
  assert.equal(text(panel, 'fsbTrialTerms'), 'Complimentary Credits have limited usage and expire within 30 days.');
  assert.equal(text(panel, 'fsbTrialStatus'), '100% and 30 days left. Your credits start the first time you use them.');
  assert.equal(panel.control('fsbTrialMeter').getAttribute('aria-valuenow'), '100');
  assert.equal(panel.control('fsbTrialLeft').style.width, '100%');

  const other = await openPanel({}, { trial: { ok: true, state: 'new', usedUsd: 0, limitUsd: 2.5, days: 14, startedAt: null, endsAt: null, pausedUntil: null } });
  assert.equal(text(other, 'fsbTrialTerms'), 'Complimentary Credits have limited usage and expire within 14 days.', 'another number of days on the server shows without a new build');
  assert.equal(text(other, 'fsbTrialStatus'), '100% and 14 days left. Your credits start the first time you use them.');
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

test('a trial under way shows what is left, how many days and until when', async () => {
  const endsAt = inDays(24);
  const panel = await openPanel({ fsbTrialId: ID }, { trial: active(0.074, endsAt) });
  assert.equal(text(panel, 'fsbTrialStatus'), '92% and 24 days left, until ' + date(endsAt) + '.', 'what is left is cut, not rounded up');
  assert.equal(panel.control('fsbTrialStatus').dataset.phase, 'active');
  assert.equal(panel.control('fsbTrialMeter').getAttribute('aria-valuenow'), '92', 'the meter says what the line under it says');
  assert.equal(panel.control('fsbTrialLeft').style.width, '92%');
  assert.equal(panel.stored.fsbTrialState.state, 'active', 'the answer is stored for the bar and the mic');
  assert.equal(panel.stored.fsbTrialState.usedUsd, 0.074);
});

test('the percentage, the days and the date follow the page\'s language, which is known only after the block was first written', async () => {
  const endsAt = inDays(24);
  const panel = await openPanel({ fsbTrialId: ID }, { trial: active(0.27, endsAt) });
  await panel.speak('de');
  const percent = new Intl.NumberFormat('de', { style: 'percent' }).format(0.73);
  assert.notEqual(percent, '73%', 'German sets a space before the sign');
  const day = new Intl.DateTimeFormat('de', { dateStyle: 'medium' }).format(new Date(endsAt));
  assert.equal(text(panel, 'fsbTrialStatus'), percent + ' and 24 Tage left, until ' + day + '.');
});

test('the days left are counted up, so the last day is one day', async () => {
  const endsAt = inDays(0.4);
  const panel = await openPanel({ fsbTrialId: ID }, { trial: active(0.3, endsAt) });
  assert.equal(text(panel, 'fsbTrialStatus'), '70% and 1 day left, until ' + date(endsAt) + '.');
});

test('a trial that is used up or past its last day says so and points at a key of one\'s own', async () => {
  const spent = await openPanel({ fsbTrialId: ID }, { trial: { ...active(1.003, inDays(20)), state: 'spent' } });
  assert.equal(text(spent, 'fsbTrialStatus'), 'Your Complimentary Credits are used up. Choose another provider above and add your own API key to keep going.');
  assert.equal(spent.control('fsbTrialLeft').style.width, '0%');
  assert.equal(spent.control('fsbTrialStatus').dataset.phase, 'over');

  const expired = await openPanel({ fsbTrialId: ID }, { trial: { ...active(0.2, inDays(-1)), state: 'expired' } });
  assert.equal(text(expired, 'fsbTrialStatus'), 'Your Complimentary Credits have expired. Choose another provider above and add your own API key to keep going.');
  assert.equal(expired.control('fsbTrialLeft').style.width, '0%', 'an ended trial has nothing left, whatever it used');
});

test('paused trials name the day and the time they come back', async () => {
  const until = inDays(5);
  const panel = await openPanel({ fsbTrialId: ID }, { trial: { ...active(0.1, inDays(20)), state: 'paused', pausedUntil: until } });
  assert.equal(text(panel, 'fsbTrialStatus'),
    'Complimentary Credits are paused until ' + dateAndTime(until) + ': FSB has given out all it can for now. To keep going now, choose another provider above and add your own API key.');
  assert.equal(panel.control('fsbTrialStatus').dataset.phase, 'paused');
});

// The server ends a pause with the UTC day. West of UTC that moment is still
// the day before, so without its time the line would often name today. The time
// is written out here: one made with the page's own options would match a line
// that leaves it out.
test('a pause that ends with the UTC day says at what time that is here', async () => {
  const zone = process.env.TZ;
  process.env.TZ = 'Etc/GMT+8'; // eight hours behind UTC, all year
  try {
    const midnight = new Date();
    midnight.setUTCHours(24, 0, 0, 0);
    const panel = await openPanel({ fsbTrialId: ID }, { trial: { ...active(0.1, inDays(20)), state: 'paused', pausedUntil: midnight.toISOString() } });
    assert.match(text(panel, 'fsbTrialStatus'), /^Complimentary Credits are paused until [A-Z][a-z]{2} \d{1,2}, \d{4}, 4:00\sPM: /);
  } finally {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  }
});

test('a server that has the trial switched off reads as not available right now', async () => {
  const panel = await openPanel({}, { trial: { ok: false, reason: 'disabled', httpStatus: 503 } });
  assert.equal(text(panel, 'fsbTrialStatus'), 'Complimentary Credits are not available right now. Try again later, or choose another provider above and add your own API key.');
});

test('a server that cannot be reached leaves the block as it was stored', async () => {
  const endsAt = inDays(10);
  const stored = Trial.applyStatus(null, active(0.5, endsAt), Date.now());
  const panel = await openPanel({ fsbTrialId: ID, fsbTrialState: stored }, { trial: null });
  assert.equal(text(panel, 'fsbTrialStatus'), '50% and 10 days left, until ' + date(endsAt) + '.');
  assert.deepEqual(panel.stored.fsbTrialState, stored, 'and stores nothing new');
});

test('Test Connection asks how the trial stands and sends no prompt', async () => {
  const panel = await openPanel({ fsbTrialId: ID }, { trial: active(0.25, inDays(12)) });
  const asked = panel.trialAsks.length;
  const ok = await panel.run('checkFsbTrialConnection()');
  assert.equal(panel.trialAsks.length, asked + 1, 'it asks again, however lately the page asked');
  assert.equal(ok.ok, true);
  assert.equal(ok.provider, 'fsb');
  assert.equal(ok.model, MODEL);

  panel.trial = { ...active(1, inDays(12)), state: 'spent' };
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
  const endsAt = inDays(29);
  await panel.writeOutside({ fsbTrialState: Trial.applyStatus(null, active(0.31, endsAt), Date.now()) });
  assert.equal(text(panel, 'fsbTrialStatus'), '69% and 29 days left, until ' + date(endsAt) + '.');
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
  const endsAt = inDays(10);
  const stored = Trial.applyStatus(null, active(0.5, endsAt), Date.now());
  const panel = await openPanel({ fsbEnterpriseMode: true, fsbTrialId: ID, fsbTrialState: stored }, { trial: active(0.6, endsAt) });
  await panel.run('switchSection("api-config")');
  await panel.run('refreshFsbTrial({ force: true })');
  await panel.idle();
  assert.equal(panel.trialAsks.length, 0);
  assert.deepEqual(panel.stored.fsbTrialState, stored, 'what was stored stays');

  await panel.writeOutside({ fsbEnterpriseMode: false });
  await panel.idle();
  assert.equal(panel.trialAsks.length, 1);
  assert.equal(text(panel, 'fsbTrialStatus'), '40% and 10 days left, until ' + date(endsAt) + '.');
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
