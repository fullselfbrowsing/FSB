'use strict';

/**
 * MCP fills from the FSB vault (extension/vault/vault-fill.js) over the
 * real vault service, with a fake tab, content script, pill and Control
 * Panel (tests/helpers/vault-fill-harness.js).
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
 *   3. Cards: Enable Saved Payment Methods gates both card tools (and the
 *      page says so when a vault exists); https only. For an older server
 *      (no vaultProtocol) the card must be named, and FSB asks for approval
 *      in its Control Panel before the card is read, answered only by the
 *      tab it opened for that, one prompt at a time.
 *   4. Under vaultProtocol 2 FSB asks on the page, in the sheet's card
 *      mode, before the card is read: the named card, or a list to choose
 *      from (no card saved: answered at once, or said in the sheet after
 *      the PIN); a locked vault's PIN in the same step (FSB 0.9.95's PIN
 *      brings its cards over); Fill card refused in its first 700 ms;
 *      Decline, the 2-minute limit, a closed sheet or a replacing ask fill
 *      nothing; the tab is checked after the PIN, before the card is read
 *      and after.
 *   5. The bridge: use_payment_method needs a card id only from an older
 *      server.
 *   6. No result, pill state, sheet message or Control Panel prompt carries a
 *      password, a code, a PIN, a card number or a security code.
 *
 * Run: node tests/vault-fill.test.js
 */

const vm = require('vm');

const { makeHarness, plain, idle, read, swContext } = require('./helpers/vault-fill-harness');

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
const V1 = JSON.parse(read('tests/fixtures/legacy-vault/v1-vault.json'));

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

// ---- 3. Cards: the switch, and the Control Panel for an older server ----------

async function cardVault(options) {
  const h = makeHarness(Object.assign({ local: { enableSavedPayments: true }, tabUrl: 'https://shop.test/checkout' }, options || {}));
  await h.setupVault();
  const saved = await h.saveCard(CARD);
  return { h, id: saved.id };
}

// use_payment_method from a server that does not wait for the sheet (no
// vaultProtocol, as the shipped 0.11.5 server sends): FSB asks in its
// Control Panel, and the card must be named.
const OLD_SERVER = { vaultProtocol: undefined };

async function checkCards() {
  console.log('\n--- cards: the switch, and the Control Panel for an older server ---');
  {
    const h = makeHarness({ tabUrl: 'https://shop.test/checkout' });
    await h.setupVault();
    const saved = await h.saveCard(CARD);
    await h.chrome.storage.local.set({ enableSavedPayments: false });
    const before = h.vaultCalls.length;
    const listed = plain(await h.fill.listCards());
    const used = plain(await h.fillCard(saved.id));
    const picked = plain(await h.fillCard(undefined));
    check(listed.errorCode === 'payments_disabled' && used.errorCode === 'payments_disabled' && picked.errorCode === 'payments_disabled'
        && h.vaultCalls.slice(before).every((call) => call === 'status') && h.prompts.length === 0 && h.fills.length === 0 && h.lastAsk() === null,
    'with Enable Saved Payment Methods off, neither card tool reads a card (only whether a vault exists) or asks anyone, on the page or in the Control Panel');
    check(h.phases().filter((phase) => phase === 'payments_off').length === 2 && h.phases().every((phase) => phase === 'payments_off'),
      'and the page says saved cards are off');
    await h.chrome.storage.local.set({ enableSavedPayments: true });
    const on = plain(await h.fill.listCards());
    check(on.success === true && on.paymentMethods.length === 1 && on.paymentMethods[0].last4 === '1111'
        && holdsNone(on, [CARD.cardNumber, CARD.cvv]), 'with it on, cards list as metadata only');
  }
  {
    const h = makeHarness({ tabUrl: 'https://shop.test/checkout' });
    const result = plain(await h.fillCard('a'.repeat(32)));
    check(result.errorCode === 'payment_method_not_found' && result.reason === 'no_cards' && h.phases().every((phase) => phase === 'no_cards'),
      'with no vault, the switch being off is not the answer (turning it on would change nothing): no cards are saved');
  }
  {
    // FSB 0.9.95's vault that opens with a passphrase, a card in it: the
    // card waits to move in on the Vault page, so "no cards saved" is wrong.
    const h = makeHarness({ fixture: V1, local: { enableSavedPayments: true }, tabUrl: 'https://shop.test/checkout' });
    const picked = plain(await h.fillCard(undefined));
    const named = plain(await h.fillCard('a'.repeat(32), OLD_SERVER));
    check(picked.errorCode === 'payment_method_not_found' && picked.reason === 'legacy_waiting'
        && named.errorCode === 'payment_method_not_found' && named.reason === 'legacy_waiting'
        && h.lastAsk() === null && h.prompts.length === 0 && /Vault page/.test(picked.error),
    "an earlier vault's cards still waiting to move in: legacy_waiting, on the page and for an older server, with no sheet");
    const beside = makeHarness({ fixture: MIXED, local: { enableSavedPayments: true }, tabUrl: 'https://shop.test/checkout' });
    await beside.service.setup('135790', { keepLegacy: true });
    const empty = plain(await beside.fillCard(undefined));
    check(empty.errorCode === 'payment_method_not_found' && empty.reason === 'legacy_waiting' && beside.lastAsk() === null,
      'and so for an open vault set up beside it, with no cards of its own yet');
  }
  {
    const { h, id } = await cardVault();
    const before = h.vaultCalls.length;
    const result = plain(await h.fillCard(undefined, OLD_SERVER));
    const blank = plain(await h.fillCard('', OLD_SERVER));
    check(result.errorCode === 'invalid_request' && blank.errorCode === 'invalid_request' && /paymentMethodId/.test(result.error)
        && h.vaultCalls.length === before && h.prompts.length === 0 && h.lastAsk() === null,
    'an older server must name the card: without one nothing is read and nobody is asked');
    const pending = h.fillCard(id, OLD_SERVER);
    await idle();
    const prompt = h.prompts[0];
    check(prompt && prompt.brand === 'visa' && prompt.last4 === '1111' && prompt.merchant === 'shop.test' && prompt.title === 'Travel card'
        && typeof prompt.requestId === 'string' && holdsNone(prompt, [CARD.cardNumber, CARD.cvv]) && h.lastAsk() === null,
    'with the card named, the Control Panel asks to approve, naming title, brand, last 4 and merchant only, and opens no sheet');
    check(!h.vaultCalls.includes('resolveCard'), 'the card is not read before the approval');
    await h.approve();
    const filled = plain(await pending);
    const fill = h.fills[0] && h.fills[0].message.params;
    check(filled.success === true && fill.cardNumber === CARD.cardNumber && fill.cvv === CARD.cvv && fill.expectedOrigin === 'https://shop.test'
        && fill.billingAddress.city === 'Chicago', 'once approved, the card fills the checkout, pinned to its origin');
    check(holdsNone(filled, [CARD.cardNumber, CARD.cvv]) && filled.last4 === '1111' && filled.paymentMethodId === id && h.phases().slice(-1)[0] === 'card_filled',
      'the result names the card by last 4 only');
  }
  {
    const { h, id } = await cardVault();
    const pending = h.fillCard(id, OLD_SERVER);
    await idle();
    await h.decline();
    const result = plain(await pending);
    check(result.errorCode === 'payment_not_approved' && result.reason === 'user_declined' && !h.vaultCalls.includes('resolveCard') && h.fills.length === 0,
      'a declined fill never reads the card');
  }
  {
    const { h, id } = await cardVault({ panel: 'fails' });
    const result = plain(await h.fillCard(id, OLD_SERVER));
    check(result.errorCode === 'payment_not_approved' && result.reason === 'control_panel_unavailable' && !h.vaultCalls.includes('resolveCard'),
      'a Control Panel that does not open settles at once, and nothing is read');
  }
  {
    // Safari has no side panel, so it asks in the Control Panel tab
    // (askControlPanel). That tab closing before an answer is not a decline.
    const { h, id } = await cardVault();
    swContext.FsbPlatform = { caps: { builtInAI: false }, openControlPanel: async () => ({ id: 7 }) };
    try {
      const pending = h.fillCard(id, OLD_SERVER);
      await idle();
      const port = {
        sender: { id: h.chrome.runtime.id, url: h.origin + '/ui/control_panel.html', origin: h.origin, tab: { id: 7 }, frameId: 0 },
        onDisconnect: { addListener(fn) { port.closed = fn; } },
        onMessage: { addListener(fn) { port.answer = fn; } },
        postMessage(message) { port.prompt = message; },
        disconnect() {},
      };
      h.fill.servePaymentApprovalPort(port);
      const shown = Boolean(port.prompt) && typeof port.closed === 'function';
      // A prompt that never arrived would wait on the test clock; time it out
      // so the check fails rather than hangs.
      if (shown) port.closed();
      else await h.advance(120000);
      const result = plain(await pending);
      check(shown && result.errorCode === 'payment_not_approved' && result.reason === 'closed'
          && /Control Panel closed before the user answered/.test(result.error)
          && !h.vaultCalls.includes('resolveCard') && h.fills.length === 0 && h.timers.size === 0,
      'in Safari, a Control Panel that closes before an answer ends the card fill as closed, not declined');
    } finally {
      delete swContext.FsbPlatform;
    }
  }
  {
    const { h, id } = await cardVault();
    const pending = h.fillCard(id, OLD_SERVER);
    await idle();
    const page = h.VAULT_PAGE;
    const others = [
      Object.assign({}, page, { tab: { id: 78 } }),
      Object.assign({}, page, { frameId: 2 }),
      Object.assign({}, page, { url: h.origin + '/ui/heads-up.html', tab: { id: 41, url: 'https://shop.test/' }, frameId: 3 }),
      { id: h.chrome.runtime.id, url: 'https://shop.test/checkout', tab: { id: 41 }, frameId: 0 },
      { id: 'another-extension', url: 'chrome-extension://another-extension/ui/control_panel.html', tab: { id: 77 }, frameId: 0 },
      page,
    ].map((sender) => h.connectPanel(sender));
    check(others.every((port) => port.closed) && h.prompts.length === 1,
      'only the tab FSB opened for it sees the prompt, once: not another Control Panel, a framed copy, the bar, the site or another extension');
    h.panelPort().answer({ requestId: h.prompts[0].requestId, approved: true });
    await idle();
    check(!h.vaultCalls.includes('resolveCard'), 'Fill card in its first 700 ms does nothing');
    await h.approve({ requestId: 'nope' });
    check(!h.vaultCalls.includes('resolveCard'), 'nor does an answer that names another prompt');
    await h.advance(120000);
    const result = plain(await pending);
    check(result.errorCode === 'payment_not_approved' && result.reason === 'timeout' && h.fills.length === 0, 'nobody answering times out after 2 minutes');
  }
  {
    const { h, id } = await cardVault();
    const pending = h.fillCard(id, OLD_SERVER);
    await idle();
    h.panelPort().leave();
    const result = plain(await pending);
    check(result.reason === 'closed' && h.fills.length === 0 && h.timers.size === 0, 'closing the Control Panel is a no');
  }
  {
    const { h, id } = await cardVault();
    const first = h.fillCard(id, OLD_SERVER);
    await idle();
    const second = h.fillCard(id, OLD_SERVER);
    await idle();
    const firstResult = plain(await first);
    await h.approve();
    const secondResult = plain(await second);
    check(firstResult.reason === 'replaced' && secondResult.success === true && h.fills.length === 1,
      'a second prompt replaces the first, so one click cannot approve two fills');
  }
  {
    const { h, id } = await cardVault();
    const pending = h.fillCard(id, OLD_SERVER);
    await idle();
    h.tab.url = 'https://evil.example/checkout';
    await h.approve();
    const result = plain(await pending);
    check(result.errorCode === 'merchant_changed' && !h.vaultCalls.includes('resolveCard') && h.fills.length === 0,
      'a tab that moved after approval is refused before the card is read');
  }
  {
    const { h, id } = await cardVault({ tabUrl: 'http://shop.test/checkout' });
    const result = plain(await h.fillCard(id));
    const old = plain(await h.fillCard(id, OLD_SERVER));
    check(result.errorCode === 'card_requires_https' && old.errorCode === 'card_requires_https' && h.prompts.length === 0
        && h.lastAsk() === null && !h.vaultCalls.includes('describeCard') && !h.vaultCalls.includes('listCards'),
    'cards are never read for an http page, and nobody is asked, on the page or in the Control Panel');
  }
  {
    const { h, id } = await cardVault();
    const missing = plain(await h.fillCard('f'.repeat(32), OLD_SERVER));
    check(missing.errorCode === 'payment_method_not_found' && h.prompts.length === 0, 'an unknown card id is refused before any prompt');
    await h.service.lock();
    const old = plain(await h.fillCard(id, OLD_SERVER));
    check(old.errorCode === 'vault_locked' && h.prompts.length === 0 && h.lastAsk() === null && h.timers.size === 0,
      'locked, for an older server: vault_locked at once, with no sheet');
  }
}

// ---- 4. Cards: FSB approves on the page (vaultProtocol 2) -----------------------

const CARD_2 = {
  nickname: 'Work card',
  cardholderName: 'Ann Lee',
  cardNumber: '5555555555554444',
  expiryMonth: '11',
  expiryYear: '2029',
  cvv: '4821',
};
const CARD_KEYS = 'cardBrand,expiryMonth,expiryYearLast2,id,last4,title';

// Starts a card fill that asks on the page, and connects the sheet.
async function cardAsk(h, id, options) {
  const pending = h.fillCard(id, options);
  await idle();
  const sheet = h.openSheet();
  await sheet.ready();
  return { pending, sheet };
}

function paymentFills(h) {
  return h.fills.filter((entry) => entry.message.tool === 'fillPaymentFields');
}

async function checkRevokedCardApprovals() {
  for (const surface of ['sheet', 'Control Panel']) {
    const { h, id } = await cardVault();
    async function prompt() {
      if (surface === 'sheet') {
        const { pending, sheet } = await cardAsk(h, undefined);
        await h.advance(700);
        return { pending, approve: () => sheet.post({ type: 'fill', cardId: id }) };
      }
      const pending = h.fillCard(id, OLD_SERVER);
      await idle();
      return { pending, approve: () => h.approve() };
    }
    for (const enableAgain of [false, true]) {
      const ask = await prompt();
      await h.setPayments(false);
      if (enableAgain) await h.setPayments(true);
      await ask.approve();
      check((await ask.pending).errorCode === 'payments_disabled' && !h.vaultCalls.includes('resolveCard')
        && !paymentFills(h).length, surface + ' discards the pending approval when payments are disabled, even after re-enable');
      if (!enableAgain) await h.setPayments(true);
    }
    const reading = await prompt();
    const release = h.hold('resolveCard');
    await reading.approve();
    await idle();
    check(h.vaultCalls.includes('resolveCard'), surface + ' reached card resolution');
    // Storage has committed the change, but its notification has not arrived.
    await h.chrome.storage.local.set({ enableSavedPayments: false });
    release();
    await idle();
    check((await reading.pending).errorCode === 'payments_disabled' && !paymentFills(h).length, surface + ' checks the switch again before sending');
    await h.setPayments(true);

    const stale = await prompt();
    const newNumber = '4000000000061111'; // Different test card, same last four.
    const edit = await h.service.updateCard(id, { cardNumber: newNumber });
    await stale.approve();
    const refused = await stale.pending;
    check(edit.ok && refused.reason === 'vault_changed' && !paymentFills(h).length, surface + ' requires new approval after a same-ID edit');
    const fresh = await prompt();
    await fresh.approve();
    check((await fresh.pending).success && paymentFills(h)[0].message.params.cardNumber === newNumber, surface + ' fills the approved revision on a fresh request');
  }
}

async function checkCardSheet() {
  console.log('\n--- cards: FSB approves on the page ---');
  {
    const { h, id } = await cardVault();
    const { pending, sheet } = await cardAsk(h, id);
    const init = sheet.last();
    check(init.type === 'init' && init.mode === 'card' && init.site === 'shop.test' && init.locked === false && init.pick === false,
      'a named card on an open vault: the sheet opens in card mode, naming the merchant');
    check(Object.keys(init).sort().join() === 'cards,client,locked,mode,pick,site,type' && init.cards.length === 1
        && Object.keys(init.cards[0]).sort().join() === CARD_KEYS && init.cards[0].id === id && init.cards[0].cardBrand === 'visa'
        && init.cards[0].last4 === '1111' && init.cards[0].expiryMonth === '08' && init.cards[0].expiryYearLast2 === '31' && init.cards[0].title === 'Travel card',
    'it gets the card\'s title, brand, last 4 and expiry, and nothing else');
    check(h.prompts.length === 0 && !h.vaultCalls.includes('resolveCard') && h.fill.sheetOpenOn(h.TAB),
      'the Control Panel is not asked, and the card is not read before the approval');
    check(h.fill.sheetGuard(h.TAB, 'click', false) !== null && h.fill.sheetGuard(h.TAB, 'capture_screenshot', true) !== null
        && h.fill.sheetGuard(h.TAB, 'read_page', true) === null, 'while it asks, the agent can neither click there nor see it');
    await sheet.post({ type: 'fill', cardId: id });
    check(sheet.last().type === 'refused' && sheet.last().errorCode === 'not_armed' && !h.vaultCalls.includes('resolveCard'),
      'Fill card in its first 700 ms is refused, and nothing is read');
    await h.advance(699);
    await sheet.post({ type: 'fill', cardId: id });
    check(sheet.last().errorCode === 'not_armed', 'still at 699 ms');
    await h.advance(1);
    await sheet.post({ type: 'fill', cardId: id });
    const result = plain(await pending);
    const fill = paymentFills(h)[0] && paymentFills(h)[0].message.params;
    check(result.success === true && result.paymentMethodId === id && result.last4 === '1111' && result.merchantDomain === 'shop.test'
        && fill && fill.cardNumber === CARD.cardNumber && fill.cvv === CARD.cvv && fill.expectedOrigin === 'https://shop.test' && fill.billingAddress.city === 'Chicago',
    'from 700 ms on, Fill card fills the checkout with the card and its billing address, pinned to the origin');
    check(sheet.closed && !h.fill.sheetOpenOn(h.TAB) && JSON.stringify(h.phases()) === '["checking","ask","filling_card","card_filled"]',
      'the sheet closes, and the pill shows filling, then filled');
    check(holdsNone(result, [CARD.cardNumber, CARD.cvv]) && holdsNone(sheet.messages, [CARD.cardNumber, CARD.cvv]) && holdsNone(h.pills, [CARD.cardNumber, CARD.cvv]),
      'neither the result, the sheet nor the pill holds the card number or security code');
  }
  {
    const { h, id } = await cardVault();
    const second = await h.saveCard(CARD_2);
    const { pending, sheet } = await cardAsk(h, undefined);
    const init = sheet.last();
    check(init.mode === 'card' && init.pick === true && init.cards.length === 2 && init.cards.every((card) => Object.keys(card).sort().join() === CARD_KEYS)
        && init.cards.map((card) => card.last4).sort().join() === '1111,4444', 'no card named: the sheet lists the saved cards to choose from');
    await h.advance(700);
    await sheet.post({ type: 'fill' });
    await sheet.post({ type: 'fill', cardId: 'f'.repeat(32) });
    check(sheet.messages.slice(-2).every((m) => m.type === 'refused' && m.errorCode === 'invalid_request') && !h.vaultCalls.includes('resolveCard'),
      'Fill card needs one of the listed cards');
    await sheet.post({ type: 'fill', cardId: second.id });
    const result = plain(await pending);
    const fill = paymentFills(h)[0].message.params;
    check(result.success === true && result.paymentMethodId === second.id && result.last4 === '4444' && fill.cardNumber === CARD_2.cardNumber
        && paymentFills(h).length === 1 && id !== second.id, 'the card the user chose is the one filled, and the result names it');
  }
  {
    const { h } = await cardVault();
    const before = h.vaultCalls.length;
    await h.service.deleteCard((await h.service.listCards()).cards[0].id);
    const result = plain(await h.fillCard(undefined));
    check(result.errorCode === 'payment_method_not_found' && result.reason === 'no_cards' && h.lastAsk() === null
        && h.phases().slice(-1)[0] === 'no_cards' && h.vaultCalls.length > before, 'no card named and none saved: answered at once, no sheet; the page says none are saved');
  }
  {
    const h = makeHarness({ local: { enableSavedPayments: true }, tabUrl: 'https://shop.test/checkout' });
    const named = plain(await h.fillCard('a'.repeat(32)));
    const picked = plain(await h.fillCard(undefined));
    check(named.errorCode === 'payment_method_not_found' && picked.errorCode === 'payment_method_not_found' && picked.reason === 'no_cards'
        && h.prompts.length === 0 && h.lastAsk() === null, 'no vault: no card to fill, and no sheet opens for it');
  }
  {
    const { h } = await cardVault();
    const result = plain(await h.fillCard('f'.repeat(32)));
    check(result.errorCode === 'payment_method_not_found' && result.reason !== 'no_cards' && h.lastAsk() === null && h.prompts.length === 0,
      'an unknown card id is refused before any sheet');
  }
  {
    const { h, id } = await cardVault();
    await h.service.lock();
    const { pending, sheet } = await cardAsk(h, id);
    const init = sheet.last();
    check(init.mode === 'card' && init.locked === true && init.pinLength === 6 && init.legacy === false
        && Object.keys(init).sort().join() === 'client,legacy,locked,mode,pinLength,site,type',
    'locked: the card step asks for the vault PIN first, and names no card before the vault opens');
    await sheet.post({ type: 'fill', cardId: id });
    check(sheet.last().type === 'refused' && !h.vaultCalls.includes('describeCard'), 'Fill card cannot skip the PIN');
    await sheet.post({ type: 'unlock', pin: '000000' });
    check(sheet.last().type === 'unlock_failed' && sheet.last().errorCode === 'vault_bad_pin' && sheet.last().attemptsLeft === 4,
      'a wrong PIN says how many tries are left');
    await sheet.post({ type: 'unlock', pin: h.PIN });
    const shown = sheet.last();
    check(shown.type === 'mode' && shown.mode === 'card' && shown.locked === false && shown.cards.length === 1 && shown.cards[0].id === id
        && !sheet.closed && !h.vaultCalls.includes('resolveCard'), 'the right PIN opens the vault, and the same step shows the card');
    await sheet.post({ type: 'fill', cardId: id });
    check(sheet.last().errorCode === 'not_armed', 'Fill card waits its 700 ms from when the card is shown');
    await h.advance(700);
    await sheet.post({ type: 'fill', cardId: id });
    const result = plain(await pending);
    check(result.success === true && paymentFills(h).length === 1 && h.prompts.length === 0, 'then the card fills, with no Control Panel involved');
    check(holdsNone(sheet.messages, [h.PIN, CARD.cardNumber, CARD.cvv]), 'neither the PIN nor the card number goes back to the sheet');
  }
  {
    const { h } = await cardVault();
    const second = await h.saveCard(CARD_2);
    await h.service.lock();
    const { pending, sheet } = await cardAsk(h, '');
    await sheet.post({ type: 'unlock', pin: h.PIN });
    check(sheet.last().mode === 'card' && sheet.last().pick === true && sheet.last().cards.length === 2,
      'locked with no card named: after the PIN, the same step lists the cards');
    await h.advance(700);
    await sheet.post({ type: 'fill', cardId: second.id });
    const result = plain(await pending);
    check(result.success === true && result.last4 === '4444', 'and fills the one chosen');
  }
  {
    // FSB 0.9.95's vault waiting for its PIN, with cards in it.
    const h = makeHarness({ fixture: MIXED, local: { enableSavedPayments: true }, tabUrl: 'https://shop.test/checkout' });
    const { pending, sheet } = await cardAsk(h, undefined);
    const init = sheet.last();
    check(init.mode === 'card' && init.locked === true && init.legacy === true && init.pinLength === 4,
      'FSB 0.9.95\'s vault waiting: the card step asks for its old 4-digit PIN, and says so');
    await sheet.post({ type: 'unlock', pin: MIXED.secret });
    const listed = sheet.last();
    const expected = MIXED.expected.cards.map((card) => card.cardNumber.slice(-4)).sort().join();
    check(listed.mode === 'card' && listed.pick === true && listed.cards.map((card) => card.last4).sort().join() === expected
        && listed.cards.every((card) => Object.keys(card).sort().join() === CARD_KEYS),
    'the old PIN brings the old vault over, and the same step lists its cards');
    check(!/payment_method_|cred_|unreadable|converted/.test(JSON.stringify(sheet.messages)), 'no conversion report reaches the sheet');
    await h.advance(700);
    await sheet.post({ type: 'fill', cardId: listed.cards[0].id });
    const result = plain(await pending);
    check(result.success === true && !/payment_method_|cred_|unreadable|converted/.test(JSON.stringify(result))
        && holdsNone(result, MIXED.expected.cards.map((card) => card.cardNumber)), 'and the chosen card fills, with no conversion report and no number in the result');
  }
  {
    const h = makeHarness({ local: { enableSavedPayments: true }, tabUrl: 'https://shop.test/checkout' });
    await h.setupVault();
    await h.service.lock();
    const { pending, sheet } = await cardAsk(h, undefined);
    await sheet.post({ type: 'unlock', pin: h.PIN });
    const empty = sheet.last();
    check(empty.mode === 'card' && empty.locked === false && empty.cards.length === 0 && !sheet.closed,
      'a vault with no cards: after the PIN, the sheet says none are saved');
    await h.advance(700);
    await sheet.post({ type: 'fill' });
    check(sheet.last().type === 'refused', 'and there is nothing to fill');
    await sheet.post({ type: 'cancel' });
    const result = plain(await pending);
    check(result.errorCode === 'payment_method_not_found' && result.reason === 'no_cards' && h.phases().slice(-1)[0] === 'exit',
      'closing it reports that no cards are saved, not a declined fill');
  }
  {
    const { h, id } = await cardVault();
    const { pending, sheet } = await cardAsk(h, id);
    await h.advance(700);
    await sheet.post({ type: 'cancel' });
    const result = plain(await pending);
    check(result.errorCode === 'payment_not_approved' && result.reason === 'user_declined' && /declined/.test(result.error)
        && !h.vaultCalls.includes('resolveCard') && h.fills.length === 0 && h.phases().slice(-1)[0] === 'declined' && sheet.closed,
    'Decline: payment_not_approved (user_declined), nothing read or filled, and the page says it was declined');
  }
  {
    const { h, id } = await cardVault();
    await h.service.lock();
    const { pending, sheet } = await cardAsk(h, id);
    await sheet.post({ type: 'cancel' });
    const result = plain(await pending);
    check(result.reason === 'user_declined' && plain(await h.service.status()).state === 'locked' && !h.vaultCalls.includes('describeCard'),
      'Decline at the PIN reads nothing and leaves the vault locked');
  }
  {
    const { h, id } = await cardVault();
    const { pending, sheet } = await cardAsk(h, id);
    await h.advance(119000);
    check(!sheet.closed, 'the card step waits up to 2 minutes');
    await h.advance(1000);
    const result = plain(await pending);
    check(result.errorCode === 'payment_not_approved' && result.reason === 'timeout' && sheet.closed && h.fills.length === 0
        && !/minute/.test(result.error) && h.timers.size === 0, 'then it times out, filling nothing, and its text names no fixed duration');
  }
  {
    const { h, id } = await cardVault();
    await h.service.lock();
    const { pending, sheet } = await cardAsk(h, id);
    await h.advance(100000);
    await sheet.post({ type: 'unlock', pin: h.PIN });
    await h.advance(100000);
    check(!sheet.closed, 'after the PIN, the card gets its own 2 minutes');
    await h.advance(20000);
    const result = plain(await pending);
    check(result.reason === 'timeout' && h.fills.length === 0, 'and then times out too');
  }
  {
    const { h, id } = await cardVault();
    const { pending, sheet } = await cardAsk(h, id);
    await sheet.close();
    const result = plain(await pending);
    check(result.errorCode === 'payment_not_approved' && result.reason === 'closed' && /closed before the user answered/.test(result.error) && h.timers.size === 0,
      'a closed sheet ends the card fill at once');
  }
  {
    const { h, id } = await cardVault();
    const card = h.fillCard(id);
    await idle();
    const login = h.fillLogin();
    await idle();
    const replaced = plain(await card);
    check(replaced.errorCode === 'payment_not_approved' && replaced.reason === 'replaced'
        && replaced.error === 'Another FSB request on this tab replaced this one; nothing was filled', 'another ask on the tab replaces a card ask, and says so');
    const sheet = h.openSheet();
    await sheet.ready();
    await sheet.post({ type: 'cancel' });
    await login;
  }
  {
    const { h, id } = await cardVault();
    const { pending, sheet } = await cardAsk(h, id);
    await h.advance(700);
    h.tab.url = 'https://evil.example/checkout';
    await sheet.post({ type: 'fill', cardId: id });
    const result = plain(await pending);
    check(result.errorCode === 'merchant_changed' && !h.vaultCalls.includes('resolveCard') && h.fills.length === 0
        && h.phases().slice(-1)[0] === 'page_changed', 'a tab that moved before the approval is refused before the card is read');
  }
  {
    const { h, id } = await cardVault();
    const { pending, sheet } = await cardAsk(h, id);
    await h.advance(700);
    const release = h.hold('resolveCard');
    await sheet.post({ type: 'fill', cardId: id });
    h.tab.url = 'https://evil.example/checkout';
    release();
    const result = plain(await pending);
    check(result.errorCode === 'merchant_changed' && h.fills.length === 0, 'a tab that moved while the card was read gets nothing');
  }
  {
    const { h, id } = await cardVault();
    await h.service.lock();
    const { pending, sheet } = await cardAsk(h, id);
    h.tab.url = 'https://evil.example/checkout';
    const callsBefore = h.vaultCalls.length;
    await sheet.post({ type: 'unlock', pin: h.PIN });
    const result = plain(await pending);
    const after = h.vaultCalls.slice(callsBefore);
    check(result.errorCode === 'merchant_changed' && !after.includes('describeCard') && !after.includes('listCards') && h.fills.length === 0,
      'a tab that moved while the PIN was typed is told nothing about the card');
  }
  {
    // A card read that never answers: the ask ends 15 s after its time, and
    // the card is not filled when the read comes back.
    const { h, id } = await cardVault();
    const { pending, sheet } = await cardAsk(h, id);
    await h.advance(700);
    const release = h.hold('resolveCard');
    await sheet.post({ type: 'fill', cardId: id });
    await h.advance(135000);
    const result = plain(await pending);
    check(result.errorCode === 'payment_not_approved' && result.reason === 'timeout' && !h.fill.sheetOpenOn(h.TAB),
      'a card read that never answers ends the ask 15 s after its time');
    const pillsBefore = h.pills.length;
    release();
    await idle();
    check(paymentFills(h).length === 0 && h.pills.length === pillsBefore, 'and when it comes back, nothing is filled and the pill stays as it was');
  }
  {
    const { h, id } = await cardVault();
    const { pending, sheet } = await cardAsk(h, id);
    await h.advance(700);
    const release = h.hold('resolveCard');
    await sheet.post({ type: 'fill', cardId: id });
    const login = h.fillLogin();
    await idle();
    const replaced = plain(await pending);
    release();
    await idle();
    check(replaced.reason === 'replaced' && paymentFills(h).length === 0, 'an approved card ask replaced while the card is read fills nothing');
    const next = h.openSheet();
    await next.ready();
    await next.post({ type: 'cancel' });
    await login;
  }
  {
    const { h, id } = await cardVault({ sheetShown: false });
    const result = plain(await h.fillCard(id));
    await h.service.lock();
    const locked = plain(await h.fillCard(id));
    check(result.errorCode === 'payment_not_approved' && result.reason === 'sheet_unavailable' && locked.reason === 'sheet_unavailable'
        && h.timers.size === 0 && h.prompts.length === 0 && h.fills.length === 0, 'a page that cannot show the sheet answers at once, and fills nothing');
  }
  {
    const { h, id } = await cardVault();
    const { pending, sheet } = await cardAsk(h, id, { vaultProtocol: 3 });
    check(sheet.last().mode === 'card', 'a later server (vaultProtocol 3) gets the card mode too');
    await sheet.post({ type: 'cancel' });
    await pending;
  }
}

// ---- 5. use_payment_method in the bridge ----------------------------------------

async function checkBridge() {
  console.log('\n--- use_payment_method in the bridge ---');
  const source = read('extension/ws/mcp-bridge-client.js');
  const method = (signature) => {
    const start = source.indexOf(signature);
    return source.slice(start, source.indexOf('\n  }\n', start) + 4);
  };
  const calls = [];
  const resolverCalls = [];
  const methods = vm.runInNewContext(`({${method('  async _handleUsePaymentMethod(payload) {')},\n${method('  _vaultProtocolOf(payload) {')}})`, {
    resolveAgentTabOrError: async (agentId, params) => { resolverCalls.push({ agentId, params }); return { success: true, tabId: 41 }; },
  });
  const handler = methods._handleUsePaymentMethod;
  const client = {
    _vaultFill: () => ({ fillCardInTab: async (...args) => { calls.push(args); return { success: true }; } }),
    _vaultMissing: () => ({ success: false, errorCode: 'vault_unavailable' }),
    _vaultProtocolOf: methods._vaultProtocolOf,
    _visualClientLabel: async () => 'Claude',
    _sendToContentScript: async () => ({}),
    _vaultPillHooks: () => ({}),
  };
  const old = await handler.call(client, { agentId: 'agent_1' });
  check(old.errorCode === 'invalid_request' && old.error === 'paymentMethodId is required' && calls.length === 0 && resolverCalls.length === 0,
    'an older server that names no card is refused before anything else');
  await handler.call(client, { agentId: 'agent_1', vaultProtocol: 2 });
  check(calls.length === 1 && calls[0][0] === 41 && calls[0][1] === '' && calls[0][3].vaultProtocol === 2 && calls[0][3].askUser === true
      && resolverCalls[0].agentId === 'agent_1', 'under vaultProtocol 2 the card may be left to the user, on the agent\'s own tab');
  await handler.call(client, { agentId: 'agent_1', paymentMethodId: 'b'.repeat(32) });
  check(calls[1][1] === 'b'.repeat(32) && calls[1][3].vaultProtocol === 1, 'a named card from an older server goes to the Control Panel path');
}

// ---- 6. No secret anywhere ---------------------------------------------------

async function checkNoSecrets() {
  console.log('\n--- no secret in any result, pill state or sheet message ---');
  const typed = 'typed-' + SECRET;
  const newPin = '864213';
  const h = makeHarness({ local: { enableSavedPayments: true } });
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
  await h.saveCard(CARD_2);
  h.tab.url = 'https://shop.test/checkout';
  const cardFill = h.fillCard(card.id, OLD_SERVER);
  await idle();
  await h.approve();
  outputs.push(plain(await cardFill));
  const picked = h.fillCard(undefined);
  await idle();
  const cardSheet = h.openSheet();
  sheets.push(cardSheet);
  await cardSheet.ready();
  await h.advance(700);
  await cardSheet.post({ type: 'fill', cardId: card.id });
  outputs.push(plain(await picked));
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
  const secrets = [typed, SECRET, newPin, OTP_KEY, CARD.cardNumber, CARD.cvv, CARD_2.cardNumber, CARD_2.cvv, 'recovery 1234'];
  check(h.fills.filter((entry) => entry.message.tool === 'fillPaymentFields').length === 2, 'both card fills ran (Control Panel and page)');
  check(holdsNone(outputs, secrets), 'results: no password, PIN, code key, card number, security code or notes');
  check(holdsNone(h.pills, secrets) && holdsNone(h.prompts, secrets), 'pill states and Control Panel prompts: none either');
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
  await checkCardSheet();
  await checkRevokedCardApprovals();
  await checkBridge();
  await checkNoSecrets();
  finished = true;
  console.log(`\nvault-fill: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
