'use strict';

/**
 * The control panel keeps what the user sets, whenever they set it and
 * whatever state their AI provider is in.
 *
 * Filling the form used to wait for the provider's model list, up to five
 * seconds. Until then the page showed its own defaults, painted over what the
 * user changed, and Save stored those defaults. The real page runs here
 * (tests/helpers/settings-panel-harness.js), and the list arrives when a test
 * says so.
 */

const assert = require('node:assert/strict');
const test = require('node:test');
const { openPanel } = require('./helpers/settings-panel-harness');

// Every value differs from the page's own default, so a default that reaches storage shows.
const STORED = Object.freeze({
  providerKind: 'api', agentProviderId: '', modelProvider: 'openrouter', modelName: 'nvidia/nemotron-3.5-lightning',
  openrouterApiKey: 'sk-or-made-up', openaiApiKey: 'sk-made-up', customEndpoint: 'https://models.test/v1', lmstudioBaseUrl: 'http://localhost:4321',
  maxIterations: 60, elementCacheSize: 500, fsbAgentCap: 12, fsbTriggerCap: 20, fsbMcpSessionRetentionDays: 90,
  debugMode: true, animatedActionHighlights: false, voiceInputEnabled: true, voiceContinuous: true,
  fsbChangeReportsEnabled: false, fsbMcpSessionRecordingEnabled: false, fsbPageRecordingEnabled: false, sttProvider: 'whisper'
});
const PROVIDER = ['providerKind', 'agentProviderId', 'modelProvider', 'modelName'];
const without = (values, keys) => Object.fromEntries(Object.entries(values).filter(([key]) => !keys.includes(key)));
const settings = async (panel) => {
  const stored = await panel.opened();   // the keys are saved encrypted (tests/provider-keys.test.js)
  return Object.fromEntries(Object.keys(STORED).map((key) => [key, stored[key]]));
};
const FULL = 'IO error: No space left on device';

test('the form shows the stored settings while the provider still lists its models', async () => {
  const panel = await openPanel(STORED);
  assert.equal(panel.listsAskedFor(), 1, 'the list is on its way');
  assert.deepEqual(panel.form(), without(STORED, PROVIDER));
  await panel.listModels();
  assert.deepEqual(panel.form(), without(STORED, PROVIDER), 'and the list changes none of it');
  assert.equal(panel.control('modelName').value, STORED.modelName);
  assert.equal(panel.saveBarShown(), false);
});

test('what the user changes while the list loads stays, and Save stores it', async () => {
  const panel = await openPanel(STORED);
  panel.flip('debugMode');
  panel.set('fsbTriggerCap', '33');
  await panel.listModels();
  assert.equal(panel.control('debugMode').checked, false, 'the switch stays where the user put it');
  assert.equal(panel.control('fsbTriggerCap').value, '33');
  await panel.save();
  assert.deepEqual(await settings(panel), { ...STORED, debugMode: false, fsbTriggerCap: 33 });
});

test('Cmd+S before the list has arrived saves the change and nothing else', async () => {
  const panel = await openPanel(STORED);
  panel.flip('debugMode');
  await panel.pressSaveKeys();
  assert.deepEqual(await settings(panel), { ...STORED, debugMode: false });
  assert.deepEqual(panel.toasts, ['success: Settings saved successfully']);
  await panel.listModels();
  assert.equal(panel.control('debugMode').checked, false, 'the form still shows what was saved');
  assert.equal(panel.saveBarShown(), false);
});

test('a change right after Discard stays too', async () => {
  const panel = await openPanel(STORED);
  await panel.listModels();
  panel.set('fsbTriggerCap', '33');
  await panel.discard();
  assert.equal(panel.control('fsbTriggerCap').value, '20', 'Discard brings the stored value back at once');
  panel.flip('debugMode');
  await panel.listModels();
  await panel.save();
  assert.deepEqual(await settings(panel), { ...STORED, debugMode: false });
});

test('another provider picked while the list loads leaves the other settings alone', async () => {
  const panel = await openPanel(STORED);
  panel.set('modelProvider', 'claude-code');
  await panel.listModels();
  assert.deepEqual(panel.form(), without(STORED, PROVIDER));
  await panel.save();
  assert.deepEqual(without(await settings(panel), PROVIDER), without(STORED, PROVIDER));
  assert.equal(panel.stored.providerKind, 'agent');
  assert.equal(panel.stored.agentProviderId, 'claude-code');
});

test('a setting changed from outside while the list loads is shown and kept', async () => {
  const panel = await openPanel(STORED);
  await panel.writeOutside({ fsbTriggerCap: 7, debugMode: false });
  await panel.listModels();
  assert.equal(panel.control('fsbTriggerCap').value, '7');
  assert.equal(panel.control('debugMode').checked, false);
  panel.flip('voiceInputEnabled');
  await panel.save();
  assert.deepEqual(await settings(panel), { ...STORED, fsbTriggerCap: 7, debugMode: false, voiceInputEnabled: false });
});

test('a save Chrome refuses says so, and the changes stay for another try', async () => {
  const panel = await openPanel(STORED);
  await panel.listModels();
  panel.flip('debugMode');
  panel.writeError = FULL;
  await panel.save();
  assert.deepEqual(panel.toasts, ['error: Failed to save: ' + FULL]);
  assert.deepEqual(await settings(panel), STORED);
  assert.equal(panel.saveBarShown(), true, 'the Save bar stays');
  assert.equal(panel.asksBeforeLeaving(), true, 'and leaving still asks');
  assert.equal(panel.control('debugMode').checked, false, 'with the change in place');

  panel.writeError = null;
  await panel.save();
  assert.equal(panel.toasts.at(-1), 'success: Settings saved successfully');
  assert.deepEqual(await settings(panel), { ...STORED, debugMode: false });
  assert.equal(panel.asksBeforeLeaving(), false);
});

test('after a refused save, the same change from outside is still seen as one from outside', async () => {
  const panel = await openPanel(STORED);
  await panel.listModels();
  panel.set('fsbTriggerCap', '33');
  panel.writeError = FULL;
  await panel.save();
  assert.deepEqual([...panel.run('FSBSettingsSync.inspect().selfWriteKeys')], [], 'nothing was written, so no echo is expected');
  await panel.writeOutside({ fsbTriggerCap: 33 });
  assert.deepEqual([...panel.run('FSBSettingsSync.inspect().pending')], ['fsbTriggerCap']);
});

test('a panel that could not read the settings never saves over them', async () => {
  const panel = await openPanel(STORED, { readError: 'Corruption: checksum mismatch' });
  panel.flip('debugMode');
  await panel.save();
  assert.deepEqual(await settings(panel), STORED, 'the page shows its defaults and empty keys, so nothing goes to storage');
  assert.deepEqual(panel.toasts, ['error: Failed to save: Corruption: checksum mismatch']);
  assert.equal(panel.saveBarShown(), true);

  panel.readError = null;
  await panel.discard();
  assert.deepEqual(panel.form(), without(STORED, PROVIDER), 'Discard reads them again');
  await panel.listModels();
  panel.flip('debugMode');
  await panel.save();
  assert.deepEqual(await settings(panel), { ...STORED, debugMode: false });
});

test('a Discard that cannot read the settings does not leave the discarded changes to a later Save', async () => {
  const panel = await openPanel(STORED);
  await panel.listModels();
  panel.set('fsbTriggerCap', '33');
  panel.readError = 'Corruption: checksum mismatch';
  await panel.discard();
  panel.flip('debugMode');
  await panel.save();
  assert.deepEqual(await settings(panel), STORED);
  assert.equal(panel.toasts.at(-1), 'error: Failed to save: Corruption: checksum mismatch');
});

test('a saved model the provider no longer lists: the Save bar offers the change, leaving asks nothing', async () => {
  const panel = await openPanel(STORED, { models: ['openai/gpt-4o'] });
  await panel.listModels();
  assert.equal(panel.saveBarShown(), true);
  assert.equal(panel.asksBeforeLeaving(), false, 'the user changed nothing, so they lose nothing');
  panel.flip('debugMode');
  assert.equal(panel.asksBeforeLeaving(), true, 'their own change is another matter');
  await panel.discard();
  assert.equal(panel.asksBeforeLeaving(), false);
  await panel.listModels();
  assert.equal(panel.saveBarShown(), true);
  await panel.save();
  assert.deepEqual(await settings(panel), { ...STORED, modelName: 'openai/gpt-4o' });
});

test('LM Studio with several models and none saved: the same', async () => {
  const local = { ...STORED, modelProvider: 'lmstudio', modelName: '' };
  const panel = await openPanel(local, { models: ['one', 'two'] });
  await panel.listModels();
  assert.equal(panel.saveBarShown(), true);
  assert.equal(panel.asksBeforeLeaving(), false);
});

test('every change of the user asks before they leave, and Save ends that', async () => {
  const panel = await openPanel(STORED);
  await panel.listModels();
  assert.equal(panel.asksBeforeLeaving(), false);
  panel.set('modelProvider', 'claude-code');
  assert.equal(panel.asksBeforeLeaving(), true);
  await panel.save();
  assert.equal(panel.asksBeforeLeaving(), false);
});

// Found in a real Chrome: the bar slides out for 0.2 seconds after a save, and the
// timer that ends this also hid the bar of a change made meanwhile. It stayed away
// for every change after that one.
test('a change made while the Save bar slides out brings it back for good', async () => {
  const panel = await openPanel(STORED);
  panel.flip('debugMode');
  panel.control('saveBtn').click();
  while (!panel.toasts.length) await panel.idle(1);
  panel.flip('voiceInputEnabled');
  await panel.idle();
  assert.equal(panel.saveBarShown(), true);
  await panel.save();
  assert.deepEqual(await settings(panel), { ...STORED, debugMode: false, voiceInputEnabled: false });
  assert.equal(panel.saveBarShown(), false, 'and a save puts it away');
});

test('a change made while Chrome stores the one before still waits for a save', async () => {
  const panel = await openPanel(STORED);
  panel.flip('debugMode');
  panel.control('saveBtn').click();
  panel.flip('voiceInputEnabled');
  await panel.idle();
  assert.deepEqual(await settings(panel), { ...STORED, debugMode: false });
  assert.equal(panel.saveBarShown(), true);
  assert.equal(panel.asksBeforeLeaving(), true);
  await panel.save();
  assert.deepEqual(await settings(panel), { ...STORED, debugMode: false, voiceInputEnabled: false });
  assert.deepEqual([panel.saveBarShown(), panel.asksBeforeLeaving()], [false, false]);
});

// People who only drive FSB from a coding agent never set a provider up, and a
// provider can be out of reach. Neither has to do with the other settings.
test('Save works without an API key', async () => {
  const panel = await openPanel({});
  panel.flip('debugMode');
  assert.equal(panel.control('saveBtn').disabled, false);
  await panel.save();
  assert.equal(panel.stored.debugMode, true);
  assert.deepEqual(panel.toasts, ['success: Settings saved successfully']);
});

test('Save works while the list loads and when the provider cannot be reached, and the model stays', async () => {
  const panel = await openPanel(STORED);
  panel.flip('debugMode');
  await panel.save();
  assert.deepEqual(await settings(panel), { ...STORED, debugMode: false });
  await panel.loseProvider();
  panel.flip('voiceInputEnabled');
  await panel.save();
  assert.deepEqual(await settings(panel), { ...STORED, debugMode: false, voiceInputEnabled: false });
  assert.equal(panel.control('fullApiTest').disabled, true, 'there is still nothing to test');
});

test('a key can be taken out', async () => {
  const panel = await openPanel(STORED);
  await panel.listModels();
  panel.set('openrouterApiKey', '');
  await panel.idle();
  await panel.save();
  assert.deepEqual(await settings(panel), { ...STORED, openrouterApiKey: '' });
});

test('with LM Studio closed, the other settings are saved and its model stays', async () => {
  const local = { ...STORED, modelProvider: 'lmstudio', modelName: 'qwen/qwen3.6-27b' };
  const panel = await openPanel(local);
  await panel.loseProvider();
  panel.flip('debugMode');
  await panel.save();
  assert.deepEqual(await settings(panel), { ...local, debugMode: false });
});

test('a provider that is not ready is not saved, and the page says why', async () => {
  for (const [provider, reason] of [
    ['anthropic', 'error: Provide an API key before saving this provider'],
    ['openai', 'error: Load an available model from this provider before saving'],
    ['lmstudio', 'error: Load and select an LM Studio chat model before saving']
  ]) {
    const panel = await openPanel(STORED);
    await panel.listModels();
    panel.set('modelProvider', provider);
    await panel.loseProvider();
    panel.flip('debugMode');
    await panel.save();
    assert.deepEqual(panel.toasts, [reason]);
    assert.deepEqual(await settings(panel), STORED, provider);
    assert.equal(panel.saveBarShown(), true, 'the changes wait for a choice that works');
  }
});
