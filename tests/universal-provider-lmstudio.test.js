'use strict';

const { PROVIDER_CONFIGS, normalizeProviderBaseUrl } = require('../extension/ai/universal-provider.js');

let passed = 0;
let failed = 0;

function assert(cond, msg) {
  if (cond) {
    passed++;
    console.log('  PASS:', msg);
  } else {
    failed++;
    console.error('  FAIL:', msg);
  }
}

function assertEqual(actual, expected, msg) {
  assert(actual === expected, msg + ' (expected: ' + expected + ', got: ' + actual + ')');
}

console.log('\n--- LM Studio endpoint normalization ---');
assertEqual(
  normalizeProviderBaseUrl('lmstudio', 'localhost:1234/v1'),
  'http://localhost:1234',
  'strips /v1 and prepends http://'
);
assertEqual(
  normalizeProviderBaseUrl('lmstudio', 'http://localhost:1234/v1/chat/completions/'),
  'http://localhost:1234',
  'strips chat completions suffix'
);
assertEqual(normalizeProviderBaseUrl('lmstudio', ''), 'http://localhost:1234', 'defaults to localhost:1234 when no URL is configured');
assertEqual(normalizeProviderBaseUrl('lmstudio', 'https://box.local:4321/'), 'https://box.local:4321', 'keeps https and the port');
assertEqual(PROVIDER_CONFIGS.lmstudio.keyField, null, 'LM Studio needs no key');

console.log('\n--- LM Studio base-URL construction sites route through normalization ---');
// The model question (ai/agent-loop-pi.js resolveModel, for a run and for Test connection) and the control panel's
// test-connection path each append /v1 to the base URL. Both must strip a pasted /v1 (LM Studio's documented
// setting form) first -- the regression was a bare trailing-slash strip
// producing .../v1/v1/chat/completions.
const fs = require('fs');
const path = require('path');
const agentLoopSrc = fs.readFileSync(path.join(__dirname, '..', 'extension', 'ai', 'agent-loop-pi.js'), 'utf8');
assert(
  agentLoopSrc.indexOf("base.normalizeProviderBaseUrl('lmstudio', endpoint) + '/v1'") !== -1,
  'the autopilot builds the LM Studio baseUrl via normalizeProviderBaseUrl (+ /v1)'
);
assert(
  agentLoopSrc.indexOf("lmstudioBaseUrl || 'http://localhost:1234').replace(/\\/+$/, '') + '/v1'") === -1,
  'the autopilot does not hand-roll a trailing-slash-only strip before appending /v1'
);
const optionsSrc = fs.readFileSync(path.join(__dirname, '..', 'extension', 'ui', 'options.js'), 'utf8');
const testIdx = optionsSrc.indexOf("action: 'test-connection'");
const optionsTestConn = optionsSrc.slice(Math.max(0, testIdx - 4000), testIdx);
assert(
  optionsSrc.indexOf('function normalizeLmStudioSettingsBaseUrl(') !== -1
    && optionsTestConn.indexOf('normalizeLmStudioSettingsBaseUrl(') !== -1
    && optionsTestConn.indexOf("lmstudioConnectionBaseUrl + '/v1'") !== -1,
  'options test-connection path uses shared normalization before re-appending /v1'
);

console.log('\n=== Results: ' + passed + ' passed, ' + failed + ' failed ===');
process.exit(failed > 0 ? 1 : 0);
