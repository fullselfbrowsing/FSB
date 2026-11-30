'use strict';

/**
 * MCP fills from the FSB vault (extension/vault/vault-fill.js) over the
 * real vault service, with a fake tab, content script, pill and side panel
 * (tests/helpers/vault-fill-harness.js).
 *
 *   1. Logins from the vault: the tab's own origin is pinned in every fill,
 *      a one-time code goes with the login, several matches return
 *      candidates (with their group), https logins never fill http pages,
 *      and a tab that moves gets nothing.
 *   2. The sheet opens only for a server that waits for it (vaultProtocol
 *      2 or higher): with no vault or a locked one, and FSB 0.9.95's vault
 *      waiting (its PIN named only while there is no vault yet); without
 *      it, every fill answers at once and asks nothing, as the shipped
 *      0.11.5 server (15 s fill timeout) needs.
 *   3. Cards: Enable Saved Payment Methods gates both card tools; FSB asks
 *      for approval in its side panel before the card is read, answered
 *      only by the side panel, one prompt at a time; https only.
 *   4. No result, pill state or sheet message carries a password, a code,
 *      a PIN, a card number or a security code.
 *
 * Run: node tests/vault-fill.test.js
 */

const { makeHarness, plain, idle, read } = require('./helpers/vault-fill-harness');

let passed = 0;
let failed = 0;

function check(cond, msg) {
  if (cond) {
    passed += 1;
    console.log('  PASS:', msg);
  } else {
    failed += 1;
    console.error('  FAIL:', msg);
  }
}

const SECRET = 'Tr41l-head-walnut!';
const OTP_KEY = 'JBSWY3DPEHPK3PXP';
const CARD = {
  nickname: 'Travel card',
  cardholderName: 'Ann Lee',
  cardNumber: '4111111111111111',
  expiryMonth: '08',
  expiryYear: '2031',
  cvv: '737',
  addressLine1: '1 Main St',
  city: 'Chicago',
  postalCode: '60601',
  country: 'US',
};
const MIXED = JSON.parse(read('tests/fixtures/legacy-vault/mixed-vault.json'));

// A secret counts only where it stands on its own: random hex ids (request
// ids, entry ids) may contain a short run of the same digits.
function holdsNone(value, secrets) {
  const text = JSON.stringify(value);
  const escape = (secret) => secret.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return secrets.every((secret) => !new RegExp('(^|[^0-9a-fA-F])' + escape(secret) + '($|[^0-9a-fA-F])').test(text));
}

async function vaultWithLogin(options, login) {
  const h = makeHarness(options);
  await h.setupVault();
  await h.saveLogin((login && login.url) || 'https://example.com', Object.assign({ username: 'ann@example.com', password: SECRET }, login || {}));
  return h;
}

// ---- 1. Logins from the vault ----------------------------------------------

async function checkLogins() {
  console.log('\n--- logins from the vault ---');
  {
    const h = await vaultWithLogin();
    const result = plain(await h.fillLogin());
    const fill = h.fills[0] && h.fills[0].message;
    check(result.success === true && result.title === 'example.com' && result.site === 'example.com'
        && JSON.stringify(result.filled) === '["username","password"]', 'a saved login fills the page');
    check(fill && fill.tool === 'fillCredentialFields' && fill.params.expectedOrigin === 'https://example.com'
        && fill.params.password === SECRET && fill.params.username === 'ann@example.com',
    'the values go to the content script only, pinned to the tab\'s own origin');
    check(holdsNone(result, [SECRET]) && !('password' in result), 'the result carries no password');
    check(JSON.stringify(h.phases()) === '["checking","signing_vault","filled_vault"]', 'the pill shows checking, signing in, then filled');
    check(holdsNone(h.pills, [SECRET]) && h.pills[1].who === 'example.com · ann@example.com', 'the pill names the login by title and username only');
  }
  {
    const h = await vaultWithLogin({}, { otp: OTP_KEY });
    const result = plain(await h.fillLogin());
    const code = h.fills[0].message.params.oneTimeCode;
    check(/^\d{6}$/.test(code) && result.success === true && holdsNone(result, [code, OTP_KEY]),
      'a login with a one-time code fills the code too, and the result carries neither code nor key');
  }
  {
    const h = await vaultWithLogin({ fillReply: (params) => ({ success: true, filled: params.oneTimeCode ? ['one-time-code'] : [], fieldsFound: { oneTimeCode: true } }) }, { otp: OTP_KEY });
    const result = plain(await h.fillLogin());
    check(result.success === true && h.phases().slice(-1)[0] === 'filled_code' && h.pills.slice(-1)[0].who === 'example.com',
      'a two-factor page that takes only the code shows "Entering the code"');
  }
  {
    const h = await vaultWithLogin();
    await h.saveLogin('https://example.com', { username: 'work@example.com', password: 'other-' + SECRET, title: 'Work' });
    const result = plain(await h.fillLogin());
    check(result.success === false && result.errorCode === 'multiple_credentials' && h.fills.length === 0,
      'two logins for the site are not guessed between');
    check(result.candidates.length === 2 && result.candidates.every((c) => Object.keys(c).sort().join() === 'group,id,title,username' && c.group === 'FSB'),
      'the candidates carry id, title, username and group only');
    check(h.phases().slice(-1)[0] === 'several' && h.pills.slice(-1)[0].count === 2, 'the pill says how many match');
    const chosen = plain(await h.fillLogin({ itemId: result.candidates[1].id }));
    check(chosen.success === true && chosen.credentialId === result.candidates[1].id, 'credential_id picks one of them');
  }
  {
    const h = await vaultWithLogin();
    const other = await h.saveLogin('https://shop.test', { username: 'bob', password: 'shop-' + SECRET });
    const result = plain(await h.fillLogin({ itemId: other.id }));
    check(result.errorCode === 'credential_domain_mismatch' && h.fills.length === 0 && !h.phases().includes('ask'),
      'a credential_id saved for another site is refused, with no sheet');
  }
  {
    const h = await vaultWithLogin({ tabUrl: 'http://example.com/login' });
    const result = plain(await h.fillLogin());
    check(result.errorCode === 'credential_needs_https' && h.fills.length === 0 && h.phases().slice(-1)[0] === 'not_https',
      'a login saved for https never fills an http page');
  }
  {
    const h = await vaultWithLogin();
    h.tab.onGet = (count) => { if (count === 2) h.tab.url = 'https://evil.example/login'; };
    const result = plain(await h.fillLogin());
    check(result.errorCode === 'page_changed' && h.fills.length === 0 && h.phases().slice(-1)[0] === 'page_changed',
      'a tab that moves to another site before the fill gets nothing');
  }
  {
    const h = await vaultWithLogin({ tabUrl: 'chrome://settings' });
    const result = plain(await h.fillLogin());
    check(result.errorCode === 'unsupported_page' && h.vaultCalls.length === 0, 'non-web tabs are refused before the vault is asked');
  }
  {
    const h = await vaultWithLogin({ fillReply: () => new Error('Receiving end does not exist') });
    const result = plain(await h.fillLogin());
    check(result.success === false && result.errorCode === 'fill_failed' && holdsNone(result, [SECRET]), 'a content script that is gone reports fill_failed');
  }
}

// ---- 2. When the sheet opens ------------------------------------------------

async function checkSheetGate() {
  console.log('\n--- the sheet opens only for a server that waits for it ---');
  {
    const h = makeHarness();
    const pending = h.fillLogin();
    await idle();
    check(h.phases().includes('ask') && h.lastAsk().frameUrl === h.SHEET_URL, 'no vault: the sheet opens on the page');
    const sheet = h.openSheet();
    await sheet.ready();
    check(sheet.last().type === 'init' && sheet.last().mode === 'type' && sheet.last().canSave === true,
      'it asks the user to type a login, with "Save to FSB vault" on');
    await sheet.post({ type: 'cancel' });
    check(plain(await pending).errorCode === 'credential_not_provided', 'a cancelled sheet fills nothing');
  }
  {
    const h = makeHarness();
    const result = plain(await h.fillLogin({ vaultProtocol: undefined }));
    check(result.errorCode === 'credential_not_found' && !h.phases().includes('ask') && h.timers.size === 0,
      'no vault and no vaultProtocol (0.11.5): credential_not_found at once, no sheet, nothing left waiting');
  }
  {
    const h = await vaultWithLogin();
    await h.service.lock();
    const old = plain(await h.fillLogin({ vaultProtocol: 1 }));
    check(old.errorCode === 'vault_locked' && h.phases().slice(-1)[0] === 'vault_locked' && !h.phases().includes('ask') && h.timers.size === 0,
      'locked and no vaultProtocol: vault_locked at once, no sheet');
    const pending = h.fillLogin();
    await idle();
    const sheet = h.openSheet();
    await sheet.ready();
    check(sheet.last().mode === 'unlock' && sheet.last().pinLength === 6 && sheet.last().legacy === false && sheet.last().canType === true,
      'locked with vaultProtocol 2: the sheet asks for the vault PIN');
    await sheet.post({ type: 'unlock', pin: h.PIN });
    const result = plain(await pending);
    check(result.success === true && h.fills.length === 1 && sheet.closed, 'the right PIN unlocks the vault, then the login fills and the sheet closes');
  }
  {
    const h = await vaultWithLogin();
    await h.service.lock();
    const text = plain(await h.fillLogin({ vaultProtocol: '2' }));
    check(text.errorCode === 'vault_locked' && !h.phases().includes('ask'), 'a vaultProtocol that is not a number counts as none');
    const pending = h.fillLogin({ vaultProtocol: 3 });
    await idle();
    check(h.phases().includes('ask'), 'a later server (vaultProtocol 3) waits for the sheet too');
    const sheet = h.openSheet();
    await sheet.ready();
    await sheet.post({ type: 'unlock', pin: h.PIN });
    check(plain(await pending).success === true, 'and gets the fill');
  }
  {
    const h = await vaultWithLogin();
    await h.service.lock();
    for (let i = 0; i < 5; i += 1) await h.service.unlock('000000');
    const blocked = plain(await h.service.status());
    const old = plain(await h.fillLogin({ vaultProtocol: undefined }));
    check(blocked.state === 'blocked' && old.errorCode === 'vault_locked', 'paused after wrong PINs, without vaultProtocol: vault_locked');
    const pending = h.fillLogin();
    await idle();
    const sheet = h.openSheet();
    await sheet.ready();
    check(sheet.last().mode === 'unlock' && sheet.last().retryAfterMs > 0, 'with it, the sheet opens with the pause still counting down');
    await sheet.post({ type: 'cancel' });
    await pending;
  }
  {
    const h = makeHarness({ fixture: MIXED, tabUrl: 'https://example.com/login' });
    const old = plain(await h.fillLogin({ vaultProtocol: undefined }));
    check(old.errorCode === 'vault_locked' && !h.phases().includes('ask'), 'FSB 0.9.95\'s vault waiting, without vaultProtocol: vault_locked');
    const pending = h.fillLogin();
    await idle();
    const sheet = h.openSheet();
    await sheet.ready();
    check(sheet.last().mode === 'unlock' && sheet.last().legacy === true && sheet.last().pinLength === 4,
      'with it, the sheet asks for the old vault\'s PIN (4 digits) and says so');
    await sheet.post({ type: 'unlock', pin: MIXED.secret });
    const result = plain(await pending);
    const fill = h.fills[0] && h.fills[0].message.params;
    check(result.success === true && fill && fill.username === 'ann@example.com', 'the old PIN brings the old vault over, then its login fills');
    check(!/unreadable|notConverted|converted|remaining|cred_/.test(JSON.stringify(result)) && !/cred_/.test(JSON.stringify(sheet.messages)),
      'no conversion report reaches the agent or the sheet');
    const status = plain(await h.service.status());
    check(status.state === 'unlocked' && status.pinLength === 4 && status.legacyPinKept === true, 'the vault now exists and keeps the old PIN');
  }
  {
    // A conversion that stopped after the vault was made: the vault is
    // unlocked and empty, and the old vault still holds the logins.
    const h = makeHarness({ fixture: MIXED, tabUrl: 'https://example.com/login' });
    const commit = h.store.commitKdbx;
    h.store.commitKdbx = async () => {
      h.store.commitKdbx = commit;
      throw Object.assign(new Error('disk full'), { name: 'QuotaExceededError' });
    };
    const first = plain(await h.service.unlock(MIXED.secret));
    const status = plain(await h.service.status());
    check(first.ok && first.conversionError && status.state === 'unlocked' && status.legacy && status.legacy.present,
      'a stopped conversion leaves the vault unlocked, with the old logins still waiting');
    const pending = h.fillLogin();
    await idle();
    const sheet = h.openSheet();
    await sheet.ready();
    check(sheet.last().mode === 'unlock' && sheet.last().legacy === false && sheet.last().pinLength === 4,
      'the sheet asks for this vault\'s own PIN, and does not mention the old vault\'s');
    await sheet.post({ type: 'unlock', pin: '0000' });
    check(sheet.last().errorCode === 'vault_bad_pin' && sheet.last().attemptsLeft === 4, 'a wrong PIN is checked against this vault, and counted');
    await sheet.post({ type: 'unlock', pin: MIXED.secret });
    const result = plain(await pending);
    check(result.success === true && h.fills[0] && h.fills[0].message.params.username === 'ann@example.com',
      'this vault\'s PIN brings the waiting logins over, and the login fills');
  }
  {
    const h = makeHarness();
    const result = plain(await h.fillLogin({ itemId: 'a'.repeat(32) }));
    check(result.errorCode === 'credential_not_found' && !h.phases().includes('ask'), 'a credential_id with no vault never opens the typing sheet');
    const quiet = plain(await h.fillLogin({ askUser: false }));
    check(quiet.errorCode === 'credential_not_found' && !h.phases().includes('ask'), 'askUser false never opens the sheet');
  }
  {
    const h = makeHarness({ sheetShown: false });
    const result = plain(await h.fillLogin());
    check(result.errorCode === 'credential_not_found' && result.reason === 'sheet_unavailable' && h.timers.size === 0,
      'a page that cannot show the sheet answers credential_not_found at once');
    await h.setupVault();
    await h.service.lock();
    const locked = plain(await h.fillLogin());
    check(locked.errorCode === 'vault_locked' && locked.reason === 'sheet_unavailable' && h.phases().slice(-1)[0] === 'vault_locked',
      'and vault_locked when it was asking for the PIN');
  }
  {
    const h = await vaultWithLogin();
    h.idb.failNext('get', 'UnknownError');
    h.idb.failNext('get', 'UnknownError');
    const result = plain(await h.fillLogin());
    check(result.errorCode === 'vault_unavailable' && h.phases().slice(-1)[0] === 'vault_error' && h.fills.length === 0,
      'a vault that cannot be read fails with vault_unavailable');
  }
  {
    const h = await vaultWithLogin();
    await h.saveLogin('https://shop.test', { username: 'bob', password: 'shop-' + SECRET });
    const result = plain(await h.fillLogin({ vaultProtocol: undefined }));
    check(result.success === true, 'an unlocked vault fills without vaultProtocol too');
  }
}

// ---- 3. Cards ----------------------------------------------------------------

async function cardVault(options) {
  const h = makeHarness(Object.assign({ local: { enableSavedPayments: true }, tabUrl: 'https://shop.test/checkout', sidePanel: 'open' }, options || {}));
  await h.setupVault();
  const saved = await h.saveCard(CARD);
  return { h, id: saved.id };
}

async function checkCards() {
  console.log('\n--- cards ---');
  {
    const h = makeHarness({ tabUrl: 'https://shop.test/checkout' });
    await h.setupVault();
    const saved = await h.saveCard(CARD);
    await h.chrome.storage.local.set({ enableSavedPayments: false });
    const before = h.vaultCalls.length;
    const listed = plain(await h.fill.listCards());
    const used = plain(await h.fillCard(saved.id));
    check(listed.errorCode === 'payments_disabled' && used.errorCode === 'payments_disabled'
        && h.vaultCalls.slice(before).every((call) => call === 'status') && h.prompts.length === 0 && h.fills.length === 0,
    'with Enable Saved Payment Methods off, neither card tool reads a card (the list checks only whether a vault exists) or asks anyone');
    await h.chrome.storage.local.set({ enableSavedPayments: true });
    const on = plain(await h.fill.listCards());
    check(on.success === true && on.paymentMethods.length === 1 && on.paymentMethods[0].last4 === '1111'
        && holdsNone(on, [CARD.cardNumber, CARD.cvv]), 'with it on, cards list as metadata only');
  }
  {
    const { h, id } = await cardVault();
    const pending = h.fillCard(id);
    await idle();
    const prompt = h.prompts[0];
    check(prompt && prompt.cardBrand === 'visa' && prompt.last4 === '1111' && prompt.merchantDomain === 'shop.test'
        && typeof prompt.requestId === 'string' && holdsNone(prompt, [CARD.cardNumber, CARD.cvv]),
    'FSB asks the side panel to approve, naming brand, last 4 and merchant only');
    check(!h.vaultCalls.includes('resolveCard'), 'the card is not read before the approval');
    h.answer('paymentFillApproved');
    const result = plain(await pending);
    const fill = h.fills[0] && h.fills[0].message.params;
    check(result.success === true && fill.cardNumber === CARD.cardNumber && fill.cvv === CARD.cvv && fill.expectedOrigin === 'https://shop.test'
        && fill.billingAddress.city === 'Chicago', 'once approved, the card fills the checkout, pinned to its origin');
    check(holdsNone(result, [CARD.cardNumber, CARD.cvv]) && result.last4 === '1111' && h.phases().slice(-1)[0] === 'card_filled',
      'the result names the card by last 4 only');
  }
  {
    const { h, id } = await cardVault();
    const pending = h.fillCard(id);
    await idle();
    h.answer('paymentFillDenied');
    const result = plain(await pending);
    check(result.errorCode === 'payment_not_approved' && result.reason === 'user_declined' && !h.vaultCalls.includes('resolveCard') && h.fills.length === 0,
      'a declined fill never reads the card');
  }
  {
    const { h, id } = await cardVault({ sidePanel: 'closed' });
    const result = plain(await h.fillCard(id));
    check(result.errorCode === 'payment_not_approved' && result.reason === 'sidepanel_unavailable' && !h.vaultCalls.includes('resolveCard'),
      'no side panel to ask settles at once, and nothing is read');
  }
  {
    const { h, id } = await cardVault();
    const pending = h.fillCard(id);
    await idle();
    const vaultPage = { id: h.chrome.runtime.id, url: h.origin + '/ui/control_panel.html', origin: h.origin, tab: { id: 7 }, frameId: 0 };
    const embedded = { id: h.chrome.runtime.id, url: h.origin + '/ui/sidepanel.html', origin: h.origin, tab: { id: 41, url: 'https://shop.test/' }, frameId: 2 };
    const content = { id: h.chrome.runtime.id, url: 'https://shop.test/checkout', tab: { id: 41 }, frameId: 0 };
    const other = { id: 'another-extension', url: 'chrome-extension://another-extension/ui/sidepanel.html' };
    const replies = [vaultPage, embedded, content, other].map((sender) => h.answer('paymentFillApproved', { sender }));
    const wrongId = h.answer('paymentFillApproved', { message: { requestId: 'nope' } });
    await idle();
    check(replies.every((r) => r.length === 0) && wrongId.length === 0 && !h.vaultCalls.includes('resolveCard'),
      'only FSB\'s side panel, echoing the request id, can approve');
    await h.advance(120000);
    const result = plain(await pending);
    check(result.errorCode === 'payment_not_approved' && result.reason === 'timeout' && h.fills.length === 0, 'nobody answering times out after 2 minutes');
  }
  {
    const { h, id } = await cardVault();
    const first = h.fillCard(id);
    await idle();
    const second = h.fillCard(id);
    await idle();
    const firstResult = plain(await first);
    h.answer('paymentFillApproved');
    const secondResult = plain(await second);
    check(firstResult.reason === 'replaced' && secondResult.success === true && h.fills.length === 1,
      'a second prompt replaces the first, so one click cannot approve two fills');
  }
  {
    const { h, id } = await cardVault();
    const pending = h.fillCard(id);
    await idle();
    h.tab.url = 'https://evil.example/checkout';
    h.answer('paymentFillApproved');
    const result = plain(await pending);
    check(result.errorCode === 'merchant_changed' && !h.vaultCalls.includes('resolveCard') && h.fills.length === 0,
      'a tab that moved after approval is refused before the card is read');
  }
  {
    const { h, id } = await cardVault({ tabUrl: 'http://shop.test/checkout' });
    const result = plain(await h.fillCard(id));
    check(result.errorCode === 'card_requires_https' && h.prompts.length === 0 && !h.vaultCalls.includes('describeCard'),
      'cards are never read for an http page, and nobody is asked');
  }
  {
    const { h, id } = await cardVault();
    const missing = plain(await h.fillCard('f'.repeat(32)));
    check(missing.errorCode === 'payment_method_not_found' && h.prompts.length === 0, 'an unknown card id is refused before any prompt');
    await h.service.lock();
    const old = plain(await h.fillCard(id, { vaultProtocol: undefined }));
    check(old.errorCode === 'vault_locked' && h.prompts.length === 0, 'locked, without vaultProtocol: vault_locked at once');
    const pending = h.fillCard(id);
    await idle();
    const sheet = h.openSheet();
    await sheet.ready();
    check(sheet.last().mode === 'unlock' && sheet.last().canType === false, 'locked, with it: the sheet asks for the PIN, with no typing');
    await sheet.post({ type: 'type_instead' });
    check(sheet.last().type === 'refused', 'a card unlock cannot switch to typing a login');
    await sheet.post({ type: 'unlock', pin: h.PIN });
    await idle();
    check(sheet.closed && h.prompts.length === 1, 'once unlocked, the sheet closes and the side panel is asked');
    h.answer('paymentFillApproved');
    const result = plain(await pending);
    check(result.success === true, 'then the card fills');
  }
  {
    const h = makeHarness({ local: { enableSavedPayments: true }, tabUrl: 'https://shop.test/checkout', sidePanel: 'open' });
    const result = plain(await h.fillCard('a'.repeat(32)));
    check(result.errorCode === 'payment_method_not_found' && h.prompts.length === 0 && h.lastAsk() === null,
      'no vault: no card to fill, and no sheet opens for it');
  }
  {
    const { h, id } = await cardVault();
    await h.service.lock();
    const pending = h.fillCard(id);
    await idle();
    const sheet = h.openSheet();
    await sheet.ready();
    await sheet.post({ type: 'cancel' });
    const result = plain(await pending);
    check(result.errorCode === 'payment_not_approved' && result.reason === 'cancelled' && h.prompts.length === 0,
      'a cancelled card unlock reads nothing and asks nobody');
  }
  {
    const { h, id } = await cardVault();
    await h.service.lock();
    const card = h.fillCard(id, { vaultProtocol: 3 });
    await idle();
    check(h.lastAsk() !== null, 'a later server (vaultProtocol 3) gets the card unlock on the page');
    const login = h.fillLogin();
    await idle();
    const replaced = plain(await card);
    check(replaced.errorCode === 'payment_not_approved' && replaced.reason === 'replaced'
        && replaced.error === 'Another FSB request on this tab replaced this one; nothing was filled',
    'a card unlock replaced by another request says so, not that the user declined');
    const sheet = h.openSheet();
    await sheet.ready();
    await sheet.close();
    const closed = plain(await login);
    check(closed.reason === 'closed' && /closed before the user answered/.test(closed.error), 'a closed sheet says it closed');
  }
  {
    const { h, id } = await cardVault({ busyGraceMs: 0 });
    await h.service.lock();
    const card = h.fillCard(id);
    await idle();
    await h.advance(120000);
    const timedOut = plain(await card);
    check(timedOut.reason === 'timeout' && timedOut.error === 'Nobody unlocked the FSB vault in time; nothing was filled'
        && !/minute/.test(timedOut.error), 'a card unlock that times out names no fixed duration');
  }
}

// ---- 4. No secret anywhere ---------------------------------------------------

async function checkNoSecrets() {
  console.log('\n--- no secret in any result, pill state or sheet message ---');
  const typed = 'typed-' + SECRET;
  const newPin = '864213';
  const h = makeHarness({ local: { enableSavedPayments: true }, sidePanel: 'open' });
  const outputs = [];
  const sheets = [];
  const pending = h.fillLogin();
  await idle();
  const sheet = h.openSheet();
  sheets.push(sheet);
  await sheet.ready();
  await sheet.post({ type: 'submit', username: 'ann', password: typed, save: true });
  await sheet.post({ type: 'create', pin: newPin });
  outputs.push(plain(await pending));
  await h.saveLogin('https://example.com', { username: 'otp', password: SECRET, otp: OTP_KEY, notes: 'recovery 1234-5678' });
  outputs.push(plain(await h.fillLogin({ itemId: undefined })));
  outputs.push(plain(await h.fill.listLogins()));
  const card = await h.saveCard(CARD);
  h.tab.url = 'https://shop.test/checkout';
  const cardFill = h.fillCard(card.id);
  await idle();
  h.answer('paymentFillApproved');
  outputs.push(plain(await cardFill));
  outputs.push(plain(await h.fill.listCards()));
  await h.service.lock();
  h.tab.url = 'https://example.com/login';
  const unlocking = h.fillLogin();
  await idle();
  const second = h.openSheet();
  sheets.push(second);
  await second.ready();
  await second.post({ type: 'unlock', pin: '000000' });
  await second.post({ type: 'unlock', pin: newPin });
  outputs.push(plain(await unlocking));
  const secrets = [typed, SECRET, newPin, OTP_KEY, CARD.cardNumber, CARD.cvv, 'recovery 1234'];
  check(holdsNone(outputs, secrets), 'results: no password, PIN, code key, card number, security code or notes');
  check(holdsNone(h.pills, secrets) && holdsNone(h.prompts, secrets), 'pill states and side-panel prompts: none either');
  check(holdsNone(sheets.map((s) => s.messages), secrets), 'messages to the sheet: none either');
  check(!/console\.(log|info|debug)/.test(read('extension/vault/vault-fill.js')), 'vault-fill.js logs nothing but warnings, which name codes only');
}

// A fill left waiting forever (on fake timers nothing else keeps Node
// alive) would end the run early without a word; that is a failure.
let finished = false;
process.on('exit', (code) => {
  if (finished || code !== 0) return;
  console.error('  FAIL: the run stopped before its last check (a fill never settled)');
  process.exitCode = 1;
});

async function run() {
  await checkLogins();
  await checkSheetGate();
  await checkCards();
  await checkNoSecrets();
  finished = true;
  console.log(`\nvault-fill: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
