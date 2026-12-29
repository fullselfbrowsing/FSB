'use strict';

// What an MCP agent reads when an FSB vault tool fails (mcp/src/errors.ts,
// mcp/src/tools/vault.ts), and what the tools send. Every vault code gets
// its own guidance under "Detected: FSB vault", the line that the agent
// must never ask for a secret in chat, and its code machine-readable at
// the end, and is never filed as a page problem with a "retry" hint. The
// codes FSB 0.9.95 sent (some only as text) read the same way. The tools
// send vaultProtocol 2 with fill_credential and use_payment_method and wait
// long enough for FSB to ask the user on the page; use_payment_method may
// leave the card to the user then.
// Runs against the compiled build (npm --prefix mcp run build).

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const buildDir = path.join(__dirname, '..', 'mcp', 'build');
const load = (name) => import(pathToFileURL(path.join(buildDir, name)).href);
const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');

const NEVER_IN_CHAT = 'Never ask for a password, PIN, one-time code or card number in chat, and never type one with type_text.';

let passed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log('  PASS:', name);
  } catch (error) {
    console.error('  FAIL:', name);
    throw error;
  }
}

// [code, the extension's text, the start of the advice]
const CODES = [
  ['vault_locked', 'The FSB vault is locked; nothing was filled on example.com', /Ask the user to unlock the vault on FSB's Vault page, then retry once; do not retry in a loop/],
  ['vault_not_configured', 'Credential vault is not configured', /older one that cannot ask the user on the page\. Tell the user to set up or unlock the vault in FSB, or to update the FSB extension/],
  ['vault_unavailable', 'FSB could not open its vault', /Vault page shows what is wrong\. Do not retry in a loop/],
  ['vault_storage_error', 'The vault file did not open', /Do not retry in a loop/],
  ['vault_unlock_throttled', 'Too many wrong PINs. Try again later', /^Next action: Do not retry now/],
  ['vault_bad_pin', 'Wrong PIN', /^Next action: Do not retry now/],
  ['vault_sheet_open', 'FSB is asking the user something on this tab (its vault sheet); click waits until they answer', /Wait for the user to answer FSB on the page/],
  ['vault_field_protected', 'FSB filled this field from the vault, so its type attribute stays as it is while the field holds that value; nothing was changed', /Next action: Leave the field as it is and go on with the form\. .*until it is emptied or another page loads\. If the field has to change, ask the user to change it on the page\./],
  ['payments_disabled', 'Saved cards are turned off in FSB (Enable Saved Payment Methods); nothing was read from the FSB vault', /^Next action: Do not retry\. Tell the user; they can turn on Enable Saved Payment Methods/],
  ['payment_not_approved', 'The user declined the card fill', /^Next action: Do not retry the fill/],
  ['payment_method_not_found', 'That card is not in the FSB vault', /Call list_payment_methods and pass one of its ids/],
  ['credential_not_found', 'No login is saved for example.com in the FSB vault', /sign in on the page themselves, or add the login on FSB's Vault page/],
  ['credential_not_provided', 'The user did not sign in to example.com; nothing was filled', /Do not call fill_credential again on your own/],
  ['credential_needs_https', 'That login is saved for an https site, and FSB never fills it on an http:// page', /Do not retry on this page/],
  ['credential_domain_mismatch', 'That login is not saved for example.com', /Call list_credentials and pass the credential_id/],
  ['card_requires_https', 'Cards are filled only on https pages', /Do not retry on this page/],
  ['multiple_credentials', 'Several saved logins match example.com', /Call list_credentials, then call fill_credential again with credential_id/],
  ['page_changed', 'The page changed before the login was filled; nothing was filled', /Check the page with read_page/],
  ['merchant_changed', 'The page changed after approval; the card was not filled', /Check the page with read_page/],
  ['invalid_request', 'paymentMethodId is required', /do not retry in a loop/],
  ['fill_failed', 'The page could not be filled: no answer', /the form may have changed/],
  ['vault_something_new', 'A code a later FSB may send', /Tell the user what happened and ask how to continue; do not retry in a loop/],
];

function nextAction(text) {
  return text.split('\n').find((line) => line.startsWith('Next action: '));
}

function tail(text) {
  return JSON.parse(text.slice(text.lastIndexOf('\n') + 1));
}

async function run() {
  const { mapFSBError } = await load('errors.js');
  const { multipleCredentialsResult, registerVaultTools } = await load('tools/vault.js');

  console.log('\n--- every vault code has its own guidance ---');
  for (const [code, error, advice] of CODES) {
    await check(`${code}: Detected: FSB vault, its advice, the never-in-chat line and its code`, () => {
      const out = mapFSBError({ success: false, errorCode: code, error });
      assert.equal(out.isError, true);
      const text = out.content[0].text;
      assert.match(text, /^Detected: FSB vault/);
      assert.ok(!/Page navigation|Detected: Page state|Refresh page state/.test(text), text);
      assert.ok(text.includes(error), 'keeps the extension\'s reason');
      assert.match(code === 'vault_unlock_throttled' || code === 'vault_bad_pin' || code === 'payments_disabled' || code === 'payment_not_approved'
        ? nextAction(text) : text, advice);
      assert.ok(nextAction(text).endsWith(NEVER_IN_CHAT), 'the next action ends with the never-in-chat line');
      assert.equal(text.split(NEVER_IN_CHAT).length, 2, 'the line appears exactly once');
      assert.deepEqual(tail(text), { errorCode: code });
    });
  }
  await check('a reason is kept in the code line', () => {
    const text = mapFSBError({ success: false, errorCode: 'credential_not_provided', reason: 'cancelled', error: 'The user did not sign in to example.com; nothing was filled' }).content[0].text;
    assert.deepEqual(tail(text), { errorCode: 'credential_not_provided', reason: 'cancelled' });
  });

  console.log('\n--- advice that depends on why ---');
  await check('a locked vault FSB could not ask about points at the Vault page', () => {
    const text = mapFSBError({ success: false, errorCode: 'vault_locked', reason: 'sheet_unavailable', error: 'The FSB vault is locked' }).content[0].text;
    assert.match(nextAction(text), /^Next action: FSB could not ask for the PIN on this page\. Ask the user to unlock the vault on FSB's Vault page, then retry once\./);
  });
  await check('list_credentials on a locked vault points at fill_credential, which asks on the page', () => {
    const text = mapFSBError({ success: false, errorCode: 'vault_locked', error: 'The FSB vault is locked' }, { vaultTool: 'list_credentials' }).content[0].text;
    assert.match(nextAction(text), /^Next action: Call fill_credential on the agent's tab instead: FSB asks the user for the vault PIN on the page\./);
    // FSB 0.9.95 sends vault_locked too, and its fill_credential asks nothing.
    assert.match(nextAction(text), /If fill_credential then says no credential was found, the FSB extension is an older one that does not ask: have the user unlock the vault in FSB first\./);
    assert.deepEqual(tail(text), { errorCode: 'vault_locked' }, 'the tool name stays out of the code line');
  });
  await check('list_payment_methods on a locked vault points at use_payment_method with no card id: FSB asks for the PIN and the card on the page', () => {
    const text = mapFSBError({ success: false, errorCode: 'vault_locked', error: 'The FSB vault is locked' }, { vaultTool: 'list_payment_methods' }).content[0].text;
    assert.match(nextAction(text), /^Next action: Call use_payment_method on the agent's tab instead, without payment_method_id: FSB asks the user for the vault PIN on the page and lets them choose the card\./);
    assert.match(nextAction(text), /Otherwise ask the user to unlock the vault on FSB's Vault page, then call list_payment_methods once more/);
    assert.ok(!/fill_credential|card id from an earlier/.test(nextAction(text)));
  });
  await check('a card prompt with no side panel asks for the side panel', () => {
    const text = mapFSBError({ success: false, errorCode: 'payment_not_approved', reason: 'sidepanel_unavailable', error: 'Card fills are approved in the FSB side panel, which is not open; nothing was filled' }).content[0].text;
    assert.match(nextAction(text), /open FSB's side panel, then call use_payment_method once more/);
  });
  await check("FSB 0.9.95's own words for a closed side panel ask for the side panel too", () => {
    const text = mapFSBError({ success: false, error: 'Payment confirmation requires the FSB sidepanel to be open' }).content[0].text;
    assert.match(nextAction(text), /open FSB's side panel, then call use_payment_method once more/);
    assert.deepEqual(tail(text), { errorCode: 'payment_not_approved' });
  });
  await check('a declined card fill says not to retry', () => {
    const text = mapFSBError({ success: false, errorCode: 'payment_not_approved', reason: 'user_declined', error: 'The user declined the card fill on shop.test; nothing was filled' }).content[0].text;
    assert.match(nextAction(text), /^Next action: Do not retry the fill/);
    assert.deepEqual(tail(text), { errorCode: 'payment_not_approved', reason: 'user_declined' });
  });
  {
    const text = mapFSBError({ success: false, errorCode: 'payment_not_approved', reason: 'vault_changed' }).content[0].text;
    assert.match(text, /fresh fill to review the current card/);
    assert.deepEqual(tail(text), { errorCode: 'payment_not_approved', reason: 'vault_changed' });
  }
  for (const reason of ['timeout', 'closed', 'replaced']) {
    await check(`a card prompt on the page that ended (${reason}) says not to retry`, () => {
      const text = mapFSBError({ success: false, errorCode: 'payment_not_approved', reason, error: 'Nothing was filled' }).content[0].text;
      assert.match(nextAction(text), /^Next action: Do not retry the fill/);
    });
  }
  await check('a card prompt FSB could not show on the page allows one more try after checking the page', () => {
    const text = mapFSBError({ success: false, errorCode: 'payment_not_approved', reason: 'sheet_unavailable', error: 'FSB could not show its card prompt on shop.test; nothing was filled' }).content[0].text;
    assert.match(nextAction(text), /^Next action: FSB approves card fills on the page and could not show its prompt on this one\. Check that the checkout has loaded \(read_page\), then call use_payment_method once more; if it fails again, tell the user and do not retry\./);
    assert.ok(nextAction(text).endsWith(NEVER_IN_CHAT));
    assert.deepEqual(tail(text), { errorCode: 'payment_not_approved', reason: 'sheet_unavailable' });
  });
  await check('an unknown card id points at the list, or at letting the user choose', () => {
    const text = mapFSBError({ success: false, errorCode: 'payment_method_not_found', error: 'That card is not in the FSB vault' }).content[0].text;
    assert.match(nextAction(text), /^Next action: Call list_payment_methods and pass one of its ids, or call use_payment_method without payment_method_id so the user chooses the card on the page\./);
  });
  await check('no cards saved says so and not to retry', () => {
    const text = mapFSBError({ success: false, errorCode: 'payment_method_not_found', reason: 'no_cards', error: 'No cards are saved in the FSB vault' }).content[0].text;
    assert.match(nextAction(text), /^Next action: Do not retry\. Tell the user no cards are saved in their FSB vault; they can add one, or import a KeePassXC file, on FSB's Vault page, or enter the card themselves\./);
    assert.ok(!/list_payment_methods/.test(nextAction(text)));
    assert.deepEqual(tail(text), { errorCode: 'payment_method_not_found', reason: 'no_cards' });
  });
  await check("cards still in an earlier FSB version's vault point at the Vault page, not at the list", () => {
    const text = mapFSBError({ success: false, errorCode: 'payment_method_not_found', reason: 'legacy_waiting', error: 'No cards are in the FSB vault yet' }).content[0].text;
    assert.match(nextAction(text), /^Next action: Do not retry now\. Tell the user their cards are still in the vault of an earlier FSB version; they can move them into the FSB vault on FSB's Vault page/);
    assert.ok(!/list_payment_methods|no cards are saved/.test(nextAction(text)));
    assert.deepEqual(tail(text), { errorCode: 'payment_method_not_found', reason: 'legacy_waiting' });
  });
  await check('an extension that needs the card id (FSB 0.9.95) gets the list named', () => {
    const text = mapFSBError({ success: false, error: 'paymentMethodId is required' }).content[0].text;
    assert.match(nextAction(text), /^Next action: This FSB extension needs payment_method_id: call list_payment_methods and pass one of its ids; do not retry in a loop\./);
    const other = mapFSBError({ success: false, errorCode: 'invalid_request', error: 'Something else was wrong' }).content[0].text;
    assert.match(nextAction(other), /^Next action: Tell the user what happened and ask how to continue; do not retry in a loop\./);
  });

  console.log('\n--- what FSB 0.9.95 sent ---');
  const legacy = [
    [{ success: false, error: 'No credential found for example.com' }, 'credential_not_found'],
    [{ success: false, errorCode: 'vault_locked', error: 'Credential vault is locked' }, 'vault_locked'],
    [{ success: false, errorCode: 'vault_locked', error: 'Payment vault is locked' }, 'vault_locked'],
    [{ success: false, errorCode: 'vault_not_configured', error: 'Credential vault is not configured' }, 'vault_not_configured'],
    [{ success: false, errorCode: 'vault_status_unavailable', error: 'Credential vault status unavailable' }, 'vault_status_unavailable'],
    [{ success: false, error: 'Payment method not found' }, 'payment_method_not_found'],
    [{ success: false, error: 'User declined payment fill' }, 'payment_not_approved'],
    [{ success: false, error: 'Payment confirmation timed out (2 minutes)' }, 'payment_not_approved'],
    [{ success: false, error: 'Payment confirmation requires the FSB sidepanel to be open' }, 'payment_not_approved'],
    [{ success: false, error: 'paymentMethodId is required' }, 'invalid_request'],
  ];
  for (const [result, code] of legacy) {
    await check(`"${result.errorCode || result.error}" reads as ${code}`, () => {
      const text = mapFSBError(result).content[0].text;
      assert.match(text, /^Detected: FSB vault/);
      assert.ok(nextAction(text).endsWith(NEVER_IN_CHAT));
      assert.deepEqual(tail(text), { errorCode: code });
    });
  }
  await check('vault_status_unavailable gets the "could not open" advice', () => {
    const text = mapFSBError({ success: false, errorCode: 'vault_status_unavailable', error: 'Credential vault status unavailable' }).content[0].text;
    assert.match(nextAction(text), /Do not retry in a loop/);
  });
  await check('a code outside the vault\'s families is not read as a vault code', () => {
    const text = mapFSBError({ success: false, errorCode: 'unknown_timeout', error: 'Something odd happened' }).content[0].text;
    assert.ok(!/^Detected: FSB vault/.test(text) && !text.includes(NEVER_IN_CHAT), text);
  });
  await check('run_task refused while the sheet asks (the result the extension sends) reads as vault_sheet_open', () => {
    const text = mapFSBError({
      success: false,
      errorCode: 'vault_sheet_open',
      error: 'FSB is asking the user something on this tab (its vault sheet); run_task waits until they answer',
    }).content[0].text;
    assert.match(text, /^Detected: FSB vault/);
    assert.match(nextAction(text), /Wait for the user to answer FSB on the page/);
    assert.ok(!/Page navigation|Detected: Page state|Refresh page state/.test(text) && nextAction(text).endsWith(NEVER_IN_CHAT), text);
    assert.deepEqual(tail(text), { errorCode: 'vault_sheet_open' });
  });
  // The catch-all is labelled "Page state" since fsb-mcp-server 1.0.0.
  await check('non-vault errors keep the catch-all wording', () => {
    const text = mapFSBError({ success: false, error: 'Something odd happened' }).content[0].text;
    assert.match(text, /^Detected: Page state/);
    assert.ok(!text.includes(NEVER_IN_CHAT));
  });

  console.log('\n--- several matches and the typed login ---');
  await check('several matching logins return their candidates with the group, nothing else', () => {
    const out = multipleCredentialsResult({
      success: false,
      errorCode: 'multiple_credentials',
      error: 'Several saved logins match netflix.com.',
      candidates: [
        { id: 'a'.repeat(32), title: 'Netflix', username: 'a@b.com', group: 'Personal', password: 'hunter2', notes: 'x' },
        { id: 'b'.repeat(32), title: 'Netflix', username: 'a@b.com', group: 'Root/Shared' },
        { id: 'c'.repeat(32), title: 'Netflix', username: 'a@b.com', group: '' },
        { id: '', title: 'No id' },
      ],
    });
    const text = out.content[0].text;
    assert.equal(out.isError, true);
    assert.match(text, /^Detected: Several saved logins match this site\n/);
    assert.ok(nextAction(text).endsWith(NEVER_IN_CHAT));
    assert.deepEqual(JSON.parse(text.slice(text.indexOf('{'))), {
      errorCode: 'multiple_credentials',
      candidates: [
        { id: 'a'.repeat(32), title: 'Netflix', username: 'a@b.com', group: 'Personal' },
        { id: 'b'.repeat(32), title: 'Netflix', username: 'a@b.com', group: 'Root/Shared' },
        { id: 'c'.repeat(32), title: 'Netflix', username: 'a@b.com' },
      ],
    });
    assert.ok(!text.includes('hunter2') && !/"vault"/.test(text));
  });
  await check('at most 20 candidates', () => {
    const candidates = Array.from({ length: 30 }, (_, i) => ({ id: String(i).padStart(32, '0'), title: 'T', username: 'u' }));
    const text = multipleCredentialsResult({ success: false, errorCode: 'multiple_credentials', error: 'x', candidates }).content[0].text;
    assert.equal(JSON.parse(text.slice(text.indexOf('{'))).candidates.length, 20);
  });
  await check('any other result is left to mapFSBError', () => {
    assert.equal(multipleCredentialsResult({ success: false, errorCode: 'credential_not_found' }), null);
    assert.equal(multipleCredentialsResult({ success: true }), null);
  });
  await check('a typed login result passes through with saved and no value', () => {
    const out = mapFSBError({ success: true, site: 'example.com', by: 'you', filled: ['username', 'password'], fieldsFound: {}, saved: true, credentialId: 'a'.repeat(32) });
    assert.equal(out.isError, undefined);
    const result = JSON.parse(out.content[0].text);
    assert.equal(result.by, 'you');
    assert.equal(result.saved, true);
  });

  console.log('\n--- what the tools send and how long they wait ---');
  const tools = {};
  const sent = [];
  let reply = { success: true, credentials: [] };
  const server = { tool: (name, description, schema, handler) => { tools[name] = { description, schema, handler }; } };
  const bridge = { isConnected: true, sendAndWait: async (message, options) => { sent.push({ message, options }); return reply; } };
  const queue = { enqueue: (_name, fn) => fn() };
  const agentScope = { ensure: async () => 'agent_1', reset() {} };
  registerVaultTools(server, bridge, queue, agentScope);
  await check('the four vault tools are registered', () => {
    assert.deepEqual(Object.keys(tools).sort(), ['fill_credential', 'list_credentials', 'list_payment_methods', 'use_payment_method']);
  });
  await check('fill_credential sends vaultProtocol 2 and waits 260 s, and never sends the domain as the site', async () => {
    reply = { success: true, credentialId: 'a'.repeat(32), title: 'Example', site: 'example.com', filled: ['username'], fieldsFound: {} };
    await tools.fill_credential.handler({ credential_id: 'a'.repeat(32), domain: 'attacker.example', tab_id: 7 });
    const last = sent[sent.length - 1];
    assert.equal(last.message.type, 'mcp:fill-credential');
    assert.equal(last.message.payload.vaultProtocol, 2);
    assert.equal(last.message.payload.credentialId, 'a'.repeat(32));
    assert.equal(last.options.timeout, 260000);
  });
  await check('use_payment_method sends vaultProtocol 2 and waits 260 s', async () => {
    reply = { success: false, errorCode: 'payment_not_approved', reason: 'user_declined', error: 'The user declined the card fill' };
    const out = await tools.use_payment_method.handler({ payment_method_id: 'b'.repeat(32) });
    const last = sent[sent.length - 1];
    assert.equal(last.message.type, 'mcp:use-payment-method');
    assert.equal(last.message.payload.vaultProtocol, 2);
    assert.equal(last.message.payload.paymentMethodId, 'b'.repeat(32));
    assert.equal(last.options.timeout, 260000);
    assert.match(out.content[0].text, /^Detected: FSB vault/);
  });
  await check('use_payment_method with no card id leaves the card to the user, and sends no id at all', async () => {
    reply = { success: true, paymentMethodId: 'c'.repeat(32), title: 'Travel card', cardBrand: 'visa', last4: '1111', merchantDomain: 'shop.test', filled: ['cc-number'], totalFieldsDetected: 1 };
    const out = await tools.use_payment_method.handler({});
    const last = sent[sent.length - 1];
    assert.equal(last.message.type, 'mcp:use-payment-method');
    assert.equal(last.message.payload.vaultProtocol, 2);
    assert.equal('paymentMethodId' in last.message.payload, false);
    assert.equal(last.options.timeout, 260000);
    assert.equal(JSON.parse(out.content[0].text).last4, '1111');
  });
  await check('the lists wait 15 s and send nothing but their type', async () => {
    reply = { success: true, credentials: [] };
    await tools.list_credentials.handler({});
    await tools.list_payment_methods.handler({});
    const lists = sent.slice(-2);
    assert.deepEqual(lists.map((entry) => entry.message), [{ type: 'mcp:list-credentials', payload: {} }, { type: 'mcp:list-payments', payload: {} }]);
    assert.ok(lists.every((entry) => entry.options.timeout === 15000));
  });
  await check('a locked vault gets advice for the list that was refused', async () => {
    reply = { success: false, errorCode: 'vault_locked', error: 'The FSB vault is locked' };
    const logins = (await tools.list_credentials.handler({})).content[0].text;
    const cards = (await tools.list_payment_methods.handler({})).content[0].text;
    assert.match(nextAction(logins), /Call fill_credential on the agent's tab instead/);
    assert.match(nextAction(cards), /Call use_payment_method on the agent's tab instead, without payment_method_id/);
  });
  await check('several matches from fill_credential come back as candidates', async () => {
    reply = { success: false, errorCode: 'multiple_credentials', error: 'pick one', candidates: [{ id: 'a'.repeat(32), title: 'A', username: 'a', group: 'FSB' }] };
    const out = await tools.fill_credential.handler({});
    assert.match(out.content[0].text, /^Detected: Several saved logins match this site/);
  });
  await check('the descriptions name the FSB vault, the PIN on the page and FSB\'s card approval', () => {
    assert.match(tools.list_credentials.description, /FSB vault, the password vault built into the FSB extension \(KeePassXC-compatible\)/);
    assert.match(tools.fill_credential.description, /If the vault is locked, FSB first asks the user for their vault PIN on the page/);
    assert.match(tools.fill_credential.description, /saved: true or false/);
    assert.match(tools.fill_credential.description, /Never ask for a password, PIN or code in chat/);
    assert.match(tools.use_payment_method.description, /FSB asks the user to approve the fill on the page itself, showing the merchant and the card/);
    assert.match(tools.use_payment_method.description, /asks for their vault PIN in the same prompt if the vault is locked/);
    assert.match(tools.use_payment_method.description, /Omit payment_method_id to let the user choose the card in that prompt/);
    assert.match(tools.use_payment_method.description, /you do not need to ask for one in chat, but tell the user in this conversation which merchant you are filling a card for/);
    assert.match(tools.use_payment_method.description, /Never ask for a card number, security code or PIN in chat/);
    assert.ok(!/side panel/.test(tools.use_payment_method.description), 'MCP card fills are approved on the page');
    assert.match(tools.list_payment_methods.description, /payments_disabled/);
    assert.match(tools.list_payment_methods.description, /vault_locked when the vault is locked: then call use_payment_method without payment_method_id instead/);
    assert.ok(!/card id from an earlier list/.test(tools.list_payment_methods.description));
  });
  await check('the schemas take no secret, and ids stay at 140 characters at most', () => {
    const fill = tools.fill_credential.schema;
    const pay = tools.use_payment_method.schema;
    // ref, username_ref and fields name the fields to fill on an Android phone.
    // A browser is never sent them (mcp/test/phone-adapt.test.ts).
    assert.deepEqual(Object.keys(fill).sort(), ['credential_id', 'domain', 'ref', 'tab_id', 'username_ref']);
    assert.deepEqual(Object.keys(pay).sort(), ['fields', 'payment_method_id', 'ref', 'tab_id']);
    for (const schema of [fill.ref, fill.username_ref, pay.ref, pay.fields]) {
      assert.equal(schema.safeParse(undefined).success, true, 'a phone-only argument is optional');
      assert.match(schema.description, /phone/i);
    }
    assert.equal(fill.credential_id.safeParse('x'.repeat(141)).success, false);
    assert.equal(pay.payment_method_id.safeParse('x'.repeat(141)).success, false);
    assert.equal(pay.payment_method_id.safeParse(undefined).success, true, 'payment_method_id is optional: the user can choose the card on the page');
    assert.match(pay.payment_method_id.description, /^Optional\. ID of the card to use \(from list_payment_methods\)\. Omit it to let the user choose the card in FSB's prompt on the page\.$/);
  });

  console.log('\n--- the sources ---');
  await check('errors.ts appends the never-in-chat line in one place and has no sign-in failure advice left', () => {
    const source = read('mcp/src/errors.ts');
    assert.equal((source.match(/\$\{NEVER_IN_CHAT\}/g) || []).length, 1);
    assert.ok(!/authFailedNextAction/.test(source));
    assert.match(source, /vault: 'FSB vault',/);
  });
  await check('vault.ts uses the shared line, and candidates carry a group, not a vault', () => {
    const source = read('mcp/src/tools/vault.ts');
    assert.ok(source.includes("import { mapFSBError, NEVER_IN_CHAT } from '../errors.js';"));
    assert.ok(!/candidate\.vault/.test(source));
    assert.match(source, /const VAULT_PROTOCOL = 2;/);
  });

  console.log(`\nvault-mcp-errors: ${passed} passed, 0 failed`);
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
