'use strict';

// list_credentials / list_payment_methods are answered from the FSB vault
// built into the extension (extension/ws/mcp-bridge-client.js through
// extension/vault/vault-fill.js). No vault yet lists as an empty success
// (cards too, whatever Enable Saved Payment Methods says, since there is no
// card to keep back), a locked vault fails with vault_locked, saved cards
// in a vault stay off while that setting is off (payments_disabled), and
// each item is projected to metadata only.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../extension/ws/mcp-bridge-client.js'), 'utf8');
const fillSource = fs.readFileSync(path.join(__dirname, '../extension/vault/vault-fill.js'), 'utf8');

function extractMethod(name) {
  const signature = `  async ${name}() {`;
  const start = source.indexOf(signature);
  assert.ok(start >= 0, `${name} exists`);
  const end = source.indexOf('\n  async ', start + 10);
  return vm.runInNewContext(`({${source.slice(start, end)}}).${name}`);
}

function extractSyncMethod(name) {
  const start = source.indexOf(`  ${name}(`);
  assert.ok(start >= 0, `${name} exists`);
  const end = source.indexOf('\n  }\n', start) + 4;
  return vm.runInNewContext(`({${source.slice(start, end)}}).${name}`);
}

const vaultMissing = extractSyncMethod('_vaultMissing');

// The real fill layer over a stand-in vault service and settings.
function fillWith(vault, local) {
  const context = { console, URL, setTimeout, clearTimeout };
  context.globalThis = context;
  vm.runInNewContext(fillSource, context, { filename: 'vault/vault-fill.js' });
  const settings = Object.assign({}, local);
  const chrome = {
    runtime: { id: 'fsb-test' },
    storage: { local: { get: async (key) => (Object.prototype.hasOwnProperty.call(settings, key) ? { [key]: settings[key] } : {}) } },
  };
  return context.FsbVaultFill.createVaultFill({ vault, chrome });
}

function clientWith(fill) {
  return { _vaultMissing: vaultMissing, _vaultFill: () => fill };
}

const ID = 'a'.repeat(32);
for (const [methodName, vaultMethod, listField, resultField, secretRecord, expected, settings] of [
  [
    '_handleListCredentials', 'listLogins', 'logins', 'credentials',
    { id: ID, title: 'Example', domain: 'example.com', domains: ['example.com'], username: 'alice', hasOneTimeCode: true, group: 'FSB', password: 'hunter2', oneTimeCode: '123456', notes: 'kept' },
    { id: ID, title: 'Example', domain: 'example.com', domains: ['example.com'], username: 'alice', hasOneTimeCode: true, group: 'FSB' },
    {},
  ],
  [
    '_handleListPayments', 'listCards', 'cards', 'paymentMethods',
    { id: ID, title: 'Visa', cardBrand: 'visa', last4: '4242', cardholderName: 'A', expiryMonth: '01', expiryYearLast2: '30', cardNumber: '4242424242424242', cvv: '123' },
    { id: ID, title: 'Visa', cardBrand: 'visa', last4: '4242', cardholderName: 'A', expiryMonth: '01', expiryYearLast2: '30' },
    { enableSavedPayments: true },
  ]
]) {
  const method = extractMethod(methodName);

  test(`${methodName} reports no vault yet as an empty success`, async () => {
    const fill = fillWith({ [vaultMethod]: async () => ({ ok: true, [listField]: [], state: 'none' }) }, settings);
    const result = await method.call(clientWith(fill));
    assert.equal(result.success, true);
    assert.deepEqual(Array.from(result[resultField]), []);
  });

  test(`${methodName} passes vault failures through with their codes only`, async () => {
    for (const errorCode of ['vault_locked', 'vault_unavailable', 'vault_storage_error']) {
      const fill = fillWith({ [vaultMethod]: async () => ({ ok: false, errorCode, error: 'x', legacy: true, unreadable: ['fsb-cred-x'] }) }, settings);
      const result = await method.call(clientWith(fill));
      assert.equal(result.success, false);
      assert.equal(result.errorCode, errorCode);
      assert.equal('legacy' in result, false, 'nothing but the code and the text reaches an agent');
      assert.equal('unreadable' in result, false, 'no conversion report reaches an agent');
    }
  });

  test(`${methodName} projects metadata only`, async () => {
    const fill = fillWith({ [vaultMethod]: async () => ({ ok: true, [listField]: [secretRecord] }) }, settings);
    const result = await method.call(clientWith(fill));
    assert.equal(result.success, true);
    assert.deepEqual(JSON.parse(JSON.stringify(result[resultField])), [expected]);
    const serialized = JSON.stringify(result);
    for (const secret of ['hunter2', '123456', '4242424242424242', '"cvv"', 'kept']) {
      assert.equal(serialized.includes(secret), false, `${methodName} result never carries ${secret}`);
    }
  });

  test(`${methodName} fails closed when the vault did not load`, async () => {
    const missing = await method.call(clientWith(null));
    assert.equal(missing.success, false);
    assert.equal(missing.errorCode, 'vault_unavailable');
    const unloaded = await method.call(clientWith(fillWith(null, settings)));
    assert.equal(unloaded.errorCode, 'vault_unavailable');
  });
}

test('_handleListPayments stays off until Enable Saved Payment Methods is on', async () => {
  const method = extractMethod('_handleListPayments');
  let asked = 0;
  const vault = { listCards: async () => { asked += 1; return { ok: true, cards: [] }; } };
  for (const settings of [{}, { enableSavedPayments: false }, { enableSavedPayments: 'true' }]) {
    const result = await method.call(clientWith(fillWith(vault, settings)));
    assert.equal(result.success, false);
    assert.equal(result.errorCode, 'payments_disabled');
  }
  assert.equal(asked, 0, 'the vault is never asked for cards while the switch is off');
});

test('_handleListPayments with no vault yet lists nothing, as a success, even with the switch off', async () => {
  const method = extractMethod('_handleListPayments');
  let asked = 0;
  const vault = {
    status: async () => ({ ok: true, state: 'none' }),
    listCards: async () => { asked += 1; return { ok: true, cards: [] }; },
  };
  for (const settings of [{}, { enableSavedPayments: false }]) {
    const result = await method.call(clientWith(fillWith(vault, settings)));
    assert.equal(result.success, true);
    assert.deepEqual(Array.from(result.paymentMethods), []);
  }
  assert.equal(asked, 0, 'the cards themselves are never asked for while the switch is off');
  const locked = { status: async () => ({ ok: true, state: 'locked' }), listCards: vault.listCards };
  const refused = await method.call(clientWith(fillWith(locked, {})));
  assert.equal(refused.errorCode, 'payments_disabled', 'a vault that exists keeps the switch');
});
