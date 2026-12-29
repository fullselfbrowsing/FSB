'use strict';

/**
 * The FSB vault sheet: the worker side in extension/vault/vault-fill.js
 * (askInTab, serveSheetPort) over the real vault service
 * (tests/helpers/vault-fill-harness.js), and the frame itself,
 * extension/ui/credential-sheet.{html,js,css}, run in a small DOM.
 *
 *   1. The port: only the sheet frame in the asking tab, with the request
 *      nonce, is heard; a second frame cannot take a bound request.
 *   2. Unlock mode: a wrong PIN says how many tries are left, too many
 *      pause unlocking, and the right PIN after the pause fills; "Type it
 *      here instead" types with no save while the vault stays locked.
 *   3. Type and create modes: a typed login fills the page; with "Save to
 *      FSB vault" on it is saved, and with no vault yet the sheet asks for
 *      a new PIN first (the vault is made at this first save, which turns
 *      on Enable Auto-Login); Not now, a closed frame or the time running
 *      out keep the fill and save nothing.
 *   4. Endings: cancel, a closed frame, the time limit of each step, a
 *      replacing ask; a step still working when the time runs out finishes
 *      and reports what it did, within 15 s, and one that never answers
 *      ends the ask then; a replaced ask fills nothing afterwards, even
 *      between the unlock and the fill; a fill the page finishes after its
 *      ask ended shows no pill state, saves nothing and starts no step.
 *   5. The frame: masked numeric PIN fields, digits only; a complete PIN is
 *      sent once (Enter afterwards sends nothing more); fields are cleared
 *      as soon as they are sent; the wrong-PIN and pause lines (the pause
 *      read out once); hellos the page posts wait their turn; buttons off
 *      while the sheet is covered or paused; 44px hit areas; every key in
 *      the catalogs.
 *   6. The frame's card mode: the merchant and the card row; "Choose a
 *      card" with nothing chosen for the user; "No cards are saved" with
 *      only Close; the PIN field first while the vault is locked; Fill card
 *      armed 700 ms after the card shows, and again after the sheet was
 *      covered or the worker found a click too early; Escape declines; the
 *      frame sends a card id, never holds a card number, and adds no
 *      colour. The worker side of card mode is in tests/vault-fill.test.js.
 *
 * Run: node tests/vault-credential-sheet.test.js
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

const { makeHarness, plain, idle, read } = require('./helpers/vault-fill-harness');
const { createDocument, makeEvent } = require('./helpers/mini-dom');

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

const SECRET = 'tr41l-H3ad-Wa1nut';
const USER = 'maya@example.com';
const NEW_PIN = '135792';

async function lockedVault(options) {
  const h = makeHarness(options);
  await h.setupVault();
  await h.service.lock();
  return h;
}

// Starts a fill that asks, and connects the sheet frame.
async function asking(h, options) {
  const pending = h.fillLogin(options);
  await idle();
  const sheet = h.openSheet();
  await sheet.ready();
  return { pending, sheet };
}

// ---- 1. The port ---------------------------------------------------------------

async function checkPort() {
  console.log('\n--- only the sheet frame in the asking tab, with the nonce, is heard ---');
  const h = makeHarness();
  const pending = h.fillLogin();
  await idle();
  const ask = h.lastAsk();
  check(ask.frameUrl === h.SHEET_URL && /^[0-9a-f]{32}$/.test(ask.requestId) && /^[0-9a-f]{48}$/.test(ask.nonce)
      && !ask.frameUrl.includes(ask.nonce), 'the ask names the sheet page, a request id and a nonce, never in the frame URL');
  const good = { id: h.chrome.runtime.id, url: h.SHEET_URL, origin: h.origin, tab: { id: h.TAB }, frameId: 3 };
  const cases = [
    ['a wrong nonce', good, { nonce: 'f'.repeat(48) }],
    ['the top frame', Object.assign({}, good, { frameId: 0 }), {}],
    ['another tab', Object.assign({}, good, { tab: { id: 7 } }), {}],
    ['no tab', Object.assign({}, good, { tab: undefined }), {}],
    ['another extension page', Object.assign({}, good, { url: h.origin + '/ui/sidepanel.html' }), {}],
    ['another extension', Object.assign({}, good, { id: 'other-extension' }), {}],
    ['a message other than ready', good, { type: 'submit' }],
    ['an unknown request', good, { requestId: 'a'.repeat(32) }],
  ];
  for (const [label, sender, override] of cases) {
    const forged = h.openSheet(sender);
    await forged.post(Object.assign({ type: 'ready', requestId: ask.requestId, nonce: ask.nonce }, override));
    check(forged.messages.length === 1 && forged.last().type === 'refused' && forged.last().errorCode === 'untrusted_sender',
      `refuses ${label}`);
  }
  const sheet = h.openSheet(good);
  await sheet.ready();
  check(sheet.last().type === 'init' && sheet.last().mode === 'type' && sheet.last().site === 'example.com', 'the real frame gets its mode');
  const keys = Object.keys(sheet.last()).sort().join();
  check(keys === 'canSave,client,locked,mode,site,type', 'init carries the mode, site, client and save choice only');
  const second = h.openSheet(good);
  await second.ready();
  check(second.last().type === 'refused', 'a second frame cannot take over a bound request');
  await sheet.post({ type: 'cancel' });
  await pending;
}

// ---- 2. Unlock mode --------------------------------------------------------------

async function checkUnlock() {
  console.log('\n--- unlock mode ---');
  {
    const h = await lockedVault();
    const { pending, sheet } = await asking(h);
    await sheet.post({ type: 'unlock', pin: '12' });
    check(sheet.last().type === 'unlock_failed' && sheet.last().errorCode === 'invalid_request'
        && plain(await h.service.status()).attemptsLeft === 5, 'a PIN of the wrong shape is refused without counting a try');
    await sheet.post({ type: 'unlock', pin: '000000' });
    check(sheet.last().type === 'unlock_failed' && sheet.last().errorCode === 'vault_bad_pin' && sheet.last().attemptsLeft === 4,
      'a wrong PIN says how many tries are left');
    for (let i = 0; i < 3; i += 1) await sheet.post({ type: 'unlock', pin: '000000' });
    await sheet.post({ type: 'unlock', pin: '000000' });
    const fifth = sheet.last();
    await sheet.post({ type: 'unlock', pin: h.PIN });
    const paused = sheet.last();
    check(fifth.errorCode === 'vault_bad_pin' && fifth.retryAfterMs > 0, 'the fifth wrong PIN pauses unlocking');
    check(paused.errorCode === 'vault_unlock_throttled' && paused.retryAfterMs > 0 && h.fills.length === 0,
      'during the pause even the right PIN is not tried');
    await h.advance(paused.retryAfterMs + 1000);
    await sheet.post({ type: 'unlock', pin: h.PIN });
    // The vault was empty, so the open vault asks the user to type instead.
    check(sheet.last().type === 'mode' && sheet.last().mode === 'type' && sheet.last().canSave === true && !sheet.closed,
      'after the pause the right PIN unlocks, and with nothing saved the same sheet asks to type a login');
    await sheet.post({ type: 'submit', username: USER, password: SECRET, save: true });
    const typed = plain(await pending);
    check(typed.success === true && typed.by === 'you' && typed.saved === true && /^[0-9a-f]{32}$/.test(typed.credentialId),
      'the typed login fills and is saved into the vault just unlocked');
    check(h.phases().slice(-2).join() === 'signing_typed,filled_saved', 'the pill shows the typed sign-in, then the save');
  }
  {
    const h = makeHarness();
    await h.setupVault();
    await h.saveLogin('https://example.com', { username: USER, password: SECRET });
    await h.service.lock();
    const { pending, sheet } = await asking(h);
    await sheet.post({ type: 'unlock', pin: h.PIN });
    const result = plain(await pending);
    check(result.success === true && result.credentialId && h.fills[0].message.params.password === SECRET && sheet.closed,
      'with a login saved, the right PIN fills it and the sheet closes');
    check(!sheet.messages.some((m) => JSON.stringify(m).includes(h.PIN)), 'the PIN is never posted back to the frame');
  }
  {
    const h = await lockedVault();
    const { pending, sheet } = await asking(h);
    await sheet.post({ type: 'type_instead' });
    check(sheet.last().mode === 'type' && sheet.last().canSave === false && sheet.last().locked === true,
      '"Type it here instead" types with no save while the vault stays locked');
    await sheet.post({ type: 'unlock_instead' });
    check(sheet.last().mode === 'unlock', '"Unlock your FSB vault instead" goes back to the PIN');
    await sheet.post({ type: 'type_instead' });
    await sheet.post({ type: 'submit', username: USER, password: SECRET, save: true });
    const result = plain(await pending);
    check(result.success === true && result.saved === false && result.saveErrorCode === 'vault_locked'
        && h.phases().slice(-1)[0] === 'filled_not_saved', 'the typed login fills, and is not saved: the vault is locked');
    check(plain(await h.service.status()).state === 'locked', 'and the vault stays locked');
  }
  {
    const h = await lockedVault();
    const { pending, sheet } = await asking(h, { itemId: 'a'.repeat(32) });
    check(sheet.last().canType === false, 'with a credential_id the sheet offers no typing');
    await sheet.post({ type: 'type_instead' });
    check(sheet.last().type === 'refused', 'and refuses to switch to it');
    await sheet.post({ type: 'unlock', pin: h.PIN });
    const result = plain(await pending);
    check(result.errorCode === 'credential_not_found' && sheet.closed, 'an id that is not saved is reported once the vault opens');
  }
}

// ---- 3. Type and create ------------------------------------------------------------

async function checkTypeAndCreate() {
  console.log('\n--- type and create modes ---');
  {
    const h = makeHarness();
    const { pending, sheet } = await asking(h);
    await sheet.post({ type: 'submit', username: USER, password: SECRET, save: true });
    const fill = h.fills[0] && h.fills[0].message;
    check(fill && fill.params.password === SECRET && fill.params.expectedOrigin === 'https://example.com' && fill.params.oneTimeCode === '',
      'Sign in fills the tab, origin-pinned, before anything is saved');
    check(sheet.last().type === 'mode' && sheet.last().mode === 'create' && sheet.last().pinLength === 6 && !sheet.closed,
      'with no vault yet, the sheet asks for a new 6-digit PIN');
    check(h.phases().slice(-1)[0] === 'ask', 'the pill keeps the sheet up for that step (any other state would take the frame away)');
    check(!JSON.stringify(sheet.messages).includes(SECRET), 'what the user typed never comes back to the frame');
    await sheet.post({ type: 'create', pin: '1234' });
    check(sheet.last().type === 'refused' && plain(await h.service.status()).state === 'none', 'a PIN of the wrong length is refused, and no vault is made');
    await sheet.post({ type: 'create', pin: NEW_PIN });
    const result = plain(await pending);
    check(result.success === true && result.by === 'you' && result.saved === true && result.credentialId && !JSON.stringify(result).includes(SECRET),
      'Save makes the vault and saves the login; the result carries no value');
    check(h.phases().slice(-1)[0] === 'filled_saved' && h.pills.slice(-1)[0].chips.join() === 'username,password', 'then the pill says it was saved');
    const status = plain(await h.service.status());
    check(status.state === 'unlocked' && status.pinLength === 6, 'the vault is made with the new PIN and stays unlocked');
    check((await h.chrome.storage.local.get('enableLogin')).enableLogin === true, 'the first saved login turns on Enable Auto-Login');
    const again = plain(await h.fillLogin());
    check(again.success === true && h.fills[1].message.params.password === SECRET, 'the next fill comes from the vault');
  }
  {
    const h = makeHarness();
    const { pending, sheet } = await asking(h);
    await sheet.post({ type: 'submit', username: USER, password: SECRET, save: true });
    await sheet.post({ type: 'not_now' });
    const result = plain(await pending);
    check(result.success === true && result.saved === false && result.saveErrorCode === 'not_now'
        && plain(await h.service.status()).state === 'none', 'Not now keeps the fill, saves nothing and makes no vault');
  }
  for (const [label, end, code] of [
    ['a closed frame', async (h, sheet) => sheet.close(), 'closed'],
    ['the time running out', async (h) => h.advance(120000), 'timeout'],
  ]) {
    const h = makeHarness();
    const { pending, sheet } = await asking(h);
    await sheet.post({ type: 'submit', username: USER, password: SECRET, save: true });
    await end(h, sheet);
    const result = plain(await pending);
    check(result.success === true && result.saved === false && result.saveErrorCode === code && h.phases().slice(-1)[0] === 'filled_not_saved',
      `in the create step, ${label} keeps the fill and saves nothing`);
  }
  {
    const h = makeHarness();
    const { pending, sheet } = await asking(h);
    await sheet.post({ type: 'submit', username: USER, password: SECRET, save: false });
    const result = plain(await pending);
    check(result.success === true && result.saved === false && !('saveErrorCode' in result) && plain(await h.service.status()).state === 'none',
      'with "Save to FSB vault" switched off, nothing is saved and no PIN is asked');
  }
  {
    const h = makeHarness();
    const { pending, sheet } = await asking(h);
    await sheet.post({ type: 'submit', username: USER, password: '', save: true });
    const result = plain(await pending);
    check(result.success === true && result.saved === false && result.saveErrorCode === 'no_password'
        && plain(await h.service.status()).state === 'none', 'a user name alone fills, and no vault is made to save it');
  }
  {
    const h = makeHarness();
    const { pending, sheet } = await asking(h);
    await sheet.post({ type: 'submit', username: '', password: '' });
    await sheet.post({ type: 'submit', username: 'x'.repeat(2049), password: SECRET });
    check(sheet.messages.slice(-2).every((m) => m.type === 'refused') && h.fills.length === 0 && !sheet.closed,
      'an empty or oversized submit is refused and the sheet stays');
    await sheet.post({ type: 'cancel' });
    await pending;
  }
  {
    const h = makeHarness();
    const { pending, sheet } = await asking(h);
    h.tab.url = 'https://evil.example/login';
    await sheet.post({ type: 'submit', username: USER, password: SECRET, save: true });
    const result = plain(await pending);
    check(result.errorCode === 'page_changed' && h.fills.length === 0, 'a tab that moved to another site gets nothing');
  }
  {
    const h = makeHarness();
    await h.setupVault();
    await h.service.lock();
    // Unlocked elsewhere (the side panel) while the user types.
    const { pending, sheet } = await asking(h);
    await sheet.post({ type: 'type_instead' });
    await h.service.unlock(h.PIN);
    await sheet.post({ type: 'submit', username: USER, password: SECRET, save: true });
    const result = plain(await pending);
    check(result.saved === false && result.saveErrorCode === 'vault_locked', 'a sheet that offered no save never saves, even if the vault opened meanwhile');
  }
  {
    const h = makeHarness();
    const { pending, sheet } = await asking(h);
    await sheet.post({ type: 'open_vault_page' });
    check(h.opened.length === 1 && h.opened[0].url === h.origin + '/ui/control_panel.html#vault' && !sheet.closed,
      '"Forgot PIN?" opens the Vault page and leaves the sheet up');
    await sheet.post({ type: 'cancel' });
    await pending;
  }
}

// ---- 4. Endings ---------------------------------------------------------------------

async function checkEndings() {
  console.log('\n--- every other ending fills nothing ---');
  {
    const h = makeHarness();
    const { pending, sheet } = await asking(h);
    await sheet.post({ type: 'cancel' });
    const result = plain(await pending);
    check(result.errorCode === 'credential_not_provided' && result.reason === 'cancelled' && h.fills.length === 0
        && h.phases().slice(-1)[0] === 'cancelled' && sheet.closed, 'Cancel returns credential_not_provided');
  }
  {
    const h = await lockedVault();
    const { pending, sheet } = await asking(h);
    await sheet.close();
    const result = plain(await pending);
    check(result.errorCode === 'credential_not_provided' && result.reason === 'closed' && h.timers.size === 0,
      'a closed frame ends the call at once');
  }
  {
    const h = await lockedVault();
    const { pending, sheet } = await asking(h);
    await h.advance(119000);
    check(!sheet.closed, 'the unlock step waits up to 2 minutes');
    await h.advance(1000);
    const result = plain(await pending);
    check(result.errorCode === 'credential_not_provided' && result.reason === 'timeout' && sheet.closed, 'nobody answering times out');
  }
  {
    const h = await lockedVault();
    const { pending, sheet } = await asking(h);
    await h.advance(100000);
    await sheet.post({ type: 'type_instead' });
    await h.advance(100000);
    check(!sheet.closed, 'each step gets its own 2 minutes');
    await sheet.post({ type: 'unlock_instead' });
    await h.advance(39000);
    check(!sheet.closed, 'going back to the PIN starts its step again');
    await h.advance(1000);
    const result = plain(await pending);
    check(result.errorCode === 'credential_not_provided' && result.reason === 'timeout' && sheet.closed,
      'but the whole ask ends after 4 minutes, before the MCP server stops waiting (260 s)');
  }
  {
    const h = await lockedVault();
    await h.service.unlock(h.PIN);
    await h.saveLogin('https://example.com', { username: USER, password: SECRET });
    await h.service.lock();
    const { pending, sheet } = await asking(h);
    const release = h.hold('unlock');
    await sheet.post({ type: 'unlock', pin: h.PIN });
    await h.advance(130000);
    check(!sheet.closed, 'an unlock still running when the time runs out is not cut off');
    release();
    const result = plain(await pending);
    check(result.success === true && h.fills.length === 1, 'it finishes, and the login fills');
  }
  {
    const h = await lockedVault();
    const { pending, sheet } = await asking(h);
    const release = h.hold('unlock');
    await sheet.post({ type: 'unlock', pin: '000000' });
    await h.advance(130000);
    release();
    const result = plain(await pending);
    check(result.errorCode === 'credential_not_provided' && result.reason === 'timeout' && h.fills.length === 0,
      'a wrong PIN that comes back after the time ran out ends the ask');
  }
  {
    const h = makeHarness();
    await h.setupVault();
    const { pending, sheet } = await asking(h);
    const release = h.hold('saveLogin');
    await sheet.post({ type: 'submit', username: USER, password: SECRET, save: true });
    await h.advance(130000);
    release();
    const result = plain(await pending);
    check(result.success === true && result.saved === true, 'a save still running when the time runs out finishes and reports the save');
  }
  {
    const h = makeHarness();
    const first = await asking(h);
    let gateOpen;
    h.tab.gateNext = new Promise((resolve) => { gateOpen = resolve; });
    await first.sheet.post({ type: 'submit', username: USER, password: SECRET, save: true });
    const second = h.fillLogin();
    await idle();
    gateOpen();
    await idle();
    const firstResult = plain(await first.pending);
    check(firstResult.errorCode === 'credential_not_provided' && firstResult.reason === 'replaced' && h.fills.length === 0,
      'an ask replaced while its typed login is checked fills nothing');
    const sheet = h.openSheet();
    await sheet.ready();
    await sheet.post({ type: 'cancel' });
    await second;
  }
  {
    const h = makeHarness();
    const first = h.fillLogin();
    await idle();
    const firstAsk = h.lastAsk();
    const second = h.fillLogin();
    await idle();
    const replaced = plain(await first);
    check(replaced.reason === 'replaced' && h.lastAsk().requestId !== firstAsk.requestId, 'a new ask on the same tab replaces the old one');
    const stale = h.openSheet();
    await stale.post({ type: 'ready', requestId: firstAsk.requestId, nonce: firstAsk.nonce });
    check(stale.last().type === 'refused', 'the replaced request can no longer be joined');
    const sheet = h.openSheet();
    await sheet.ready();
    await sheet.post({ type: 'cancel' });
    await second;
  }
  {
    const h = makeHarness();
    const { pending, sheet } = await asking(h);
    const release = h.hold('status');
    await sheet.post({ type: 'submit', username: USER, password: SECRET, save: true });
    await sheet.close();
    check(h.timers.size === 1, 'closing the frame while a step runs does not end it');
    release();
    const result = plain(await pending);
    check(result.success === true && result.saved === false && result.saveErrorCode === 'closed',
      'the fill stands and the create step, with no frame left, saves nothing');
  }
  {
    // Replaced after the PIN opened the vault, while the tab is read again
    // before the login is typed.
    const h = await lockedVault();
    await h.service.unlock(h.PIN);
    await h.saveLogin('https://example.com', { username: USER, password: SECRET });
    await h.service.lock();
    const first = await asking(h);
    let gateOpen;
    h.tab.gateNext = new Promise((resolve) => { gateOpen = resolve; });
    await first.sheet.post({ type: 'unlock', pin: h.PIN });
    check(h.phases().slice(-1)[0] === 'signing_vault' && h.fills.length === 0, 'the unlocked fill waits on the tab');
    await h.service.lock();
    const second = h.fillLogin();
    await idle();
    const firstResult = plain(await first.pending);
    gateOpen();
    await idle();
    check(firstResult.errorCode === 'credential_not_provided' && firstResult.reason === 'replaced' && h.fills.length === 0,
      'an ask replaced between the unlock and the fill types nothing');
    check(h.phases().slice(-1)[0] === 'ask', 'and leaves the pill to the ask that replaced it');
    const sheet = h.openSheet();
    await sheet.ready();
    check(sheet.last().type === 'init' && sheet.last().mode === 'unlock', 'whose sheet still opens');
    await sheet.post({ type: 'cancel' });
    await second;
  }
  {
    // Replaced after the PIN opened the vault, while the page is typing the
    // login: the fill cannot be taken back, but it must not touch the pill,
    // whose next state would take down the sheet of the ask that replaced it.
    const h = await lockedVault();
    await h.service.unlock(h.PIN);
    await h.saveLogin('https://example.com', { username: USER, password: SECRET });
    await h.service.lock();
    const first = await asking(h);
    const release = h.holdSend();
    await first.sheet.post({ type: 'unlock', pin: h.PIN });
    check(h.fills.length === 1 && h.phases().slice(-1)[0] === 'signing_vault', 'the unlocked login is being typed');
    await h.service.lock();
    const second = h.fillLogin();
    await idle();
    const firstResult = plain(await first.pending);
    check(firstResult.reason === 'replaced', 'a new ask replaces it meanwhile');
    const pillsBefore = h.pills.length;
    release();
    await idle();
    check(h.pills.length === pillsBefore && h.phases().slice(-1)[0] === 'ask',
      'the fill that finishes after its ask was replaced shows no pill state (no filled_vault)');
    const sheet = h.openSheet();
    await sheet.ready();
    check(sheet.last().type === 'init' && sheet.last().mode === 'unlock' && h.fill.sheetOpenOn(h.TAB),
      'so the replacing ask\'s sheet still opens');
    await sheet.post({ type: 'cancel' });
    const secondResult = plain(await second);
    check(secondResult.reason === 'cancelled', 'and ends as its user chose');
  }
  {
    // The page never finishes typing an unlocked login: the ask ends 15 s
    // after its time, and the fill finishing later shows nothing.
    const h = await lockedVault();
    await h.service.unlock(h.PIN);
    await h.saveLogin('https://example.com', { username: USER, password: SECRET });
    await h.service.lock();
    const { pending, sheet } = await asking(h);
    const release = h.holdSend();
    await sheet.post({ type: 'unlock', pin: h.PIN });
    await h.advance(135000);
    const result = plain(await pending);
    check(result.reason === 'timeout' && sheet.closed && h.timers.size === 0, 'an unlocked fill the page is still typing ends the ask 15 s after its time');
    const pillsBefore = h.pills.length;
    release();
    await idle();
    check(h.pills.length === pillsBefore, 'and when the page finishes after that, no pill state follows');
  }
  {
    // A typed login the page is still filling when the ask ends, with no
    // vault yet: the save would have asked for a new PIN.
    const h = makeHarness();
    const { pending, sheet } = await asking(h);
    const release = h.holdSend();
    await sheet.post({ type: 'submit', username: USER, password: SECRET, save: true });
    check(h.fills.length === 1, 'the typed login is being filled');
    await h.advance(135000);
    const result = plain(await pending);
    check(result.errorCode === 'credential_not_provided' && result.reason === 'timeout' && sheet.closed,
      'the ask ends 15 s after its time');
    const pillsBefore = h.pills.length;
    const messagesBefore = sheet.messages.length;
    release();
    await idle();
    check(h.pills.length === pillsBefore && sheet.messages.length === messagesBefore,
      'a typed fill that finishes after its ask ended shows no pill state and asks for no PIN');
    check(h.timers.size === 0 && !h.fill.sheetOpenOn(h.TAB),
      'no create step starts, so nothing keeps the typed values in the worker');
    check(plain(await h.service.status()).state === 'none' && !h.vaultCalls.includes('setup'), 'and no vault is made');
  }
  {
    // The same with an open vault: the late fill saves nothing.
    const h = makeHarness();
    await h.setupVault();
    const { pending, sheet } = await asking(h);
    const release = h.holdSend();
    await sheet.post({ type: 'submit', username: USER, password: SECRET, save: true });
    await h.advance(135000);
    const result = plain(await pending);
    check(result.reason === 'timeout' && sheet.closed, 'a typed login the page is still filling ends the ask 15 s after its time');
    const pillsBefore = h.pills.length;
    release();
    await idle();
    const logins = plain(await h.service.listLogins());
    check(h.pills.length === pillsBefore && !h.vaultCalls.includes('saveLogin') && logins.logins.length === 0,
      'and when the page finishes after that, the login is not saved and no pill state follows');
  }
  {
    // A vault call that never answers.
    const h = await lockedVault();
    const { pending, sheet } = await asking(h);
    const release = h.hold('unlock');
    await sheet.post({ type: 'unlock', pin: h.PIN });
    await h.advance(120000);
    check(!sheet.closed && h.fill.sheetOpenOn(h.TAB), 'a step still working when the time runs out gets a little longer');
    await h.advance(15000);
    const result = plain(await pending);
    check(result.errorCode === 'credential_not_provided' && result.reason === 'timeout' && sheet.closed,
      'but one that never answers ends the ask 15 s later');
    check(h.fill.sheetGuard(h.TAB, 'click', false) === null && h.timers.size === 0, 'so the tab is free again, with nothing left waiting');
    release();
    await idle();
    check(h.fills.length === 0, 'and an unlock that answers after that fills nothing');
  }
  {
    const h = makeHarness();
    await h.setupVault();
    const { pending, sheet } = await asking(h);
    const release = h.hold('saveLogin');
    await sheet.post({ type: 'submit', username: USER, password: SECRET, save: true });
    await h.advance(135000);
    const result = plain(await pending);
    check(result.success === true && result.saved === false && result.saveErrorCode === 'timeout' && sheet.closed,
      'a typed login whose save never answers keeps the fill and reports the save as timed out');
    release();
    await idle();
  }
}

// ---- 5. The frame --------------------------------------------------------------------

const HTML = read('extension/ui/credential-sheet.html');
const CSS = read('extension/ui/credential-sheet.css');
const SHEET_JS = read('extension/ui/credential-sheet.js');
const PIN_JS = read('extension/ui/pin-input.js');
const BODY = HTML.slice(HTML.indexOf('<body>') + 6, HTML.indexOf('<script'));
const EN = JSON.parse(read('extension/_locales/en/messages.json'));

function makeFrame() {
  const document = createDocument(BODY);
  document.getElementById('sheet').getBoundingClientRect = () => ({ height: 240 });
  const clock = { now: 1000 };
  const intervals = new Map();
  let intervalId = 0;
  const timeouts = new Map();
  let timeoutId = 0;
  const windowListeners = {};
  const parentMessages = [];
  const parent = { postMessage: (message) => parentMessages.push(message) };
  const ports = [];
  let observer = null;
  const missingKeys = [];
  const context = {
    document,
    console,
    Date: { now: () => clock.now },
    setInterval: (fn, ms) => { intervalId += 1; intervals.set(intervalId, { fn, ms, next: clock.now + ms }); return intervalId; },
    clearInterval: (id) => intervals.delete(id),
    setTimeout: (fn, ms) => { timeoutId += 1; timeouts.set(timeoutId, { fn, at: clock.now + (Number(ms) || 0) }); return timeoutId; },
    clearTimeout: (id) => timeouts.delete(id),
    IntersectionObserver: function (callback) { observer = { callback }; this.observe = () => {}; },
    chrome: {
      runtime: {
        connect: (info) => {
          const port = { name: info.name, posted: [], listeners: [], disconnects: [], disconnected: false };
          port.postMessage = (message) => port.posted.push(JSON.parse(JSON.stringify(message)));
          port.onMessage = { addListener: (fn) => port.listeners.push(fn) };
          port.onDisconnect = { addListener: (fn) => port.disconnects.push(fn) };
          port.disconnect = () => { port.disconnected = true; };
          ports.push(port);
          return port;
        },
      },
    },
    fsbUiLocale: {
      text(key, english, subs) {
        if (!EN[key] || EN[key].message !== english) missingKeys.push(key + ' = ' + english);
        return String(english).replace(/\$([A-Za-z0-9_]+)\$/g, (all, name) => (subs && subs[name.toLowerCase()] != null ? String(subs[name.toLowerCase()]) : all));
      },
      // As extension/utils/ui-locale.js does: the node is marked for a
      // language change to render again.
      fill(node, key, english, subs) {
        node.setAttribute('data-i18n-live', key);
        node.setAttribute('data-i18n-en', english);
        node.textContent = this.text(key, english, subs);
      },
      boot: () => Promise.resolve(),
      apply() {},
      onChange() {},
    },
  };
  context.window = {
    parent,
    addEventListener: (type, fn) => { (windowListeners[type] = windowListeners[type] || []).push(fn); },
  };
  document.addEventListener = (type, fn) => { (windowListeners['document:' + type] = windowListeners['document:' + type] || []).push(fn); };
  context.globalThis = context;
  // credential-sheet.html loads pin-input.js, which draws the PIN digit
  // boxes, before the sheet's own script.
  vm.createContext(context);
  vm.runInContext(PIN_JS, context, { filename: 'ui/pin-input.js' });
  vm.runInContext(SHEET_JS, context, { filename: 'ui/credential-sheet.js' });
  const el = (id) => document.getElementById(id);
  // The digit boxes of a PIN row (a .cx-pins holder).
  const boxes = (id) => el(id).querySelectorAll('input.pin-digit');
  const frame = {
    document,
    el,
    ports,
    parentMessages,
    missingKeys,
    port: () => ports[ports.length - 1],
    posted: () => frame.port().posted,
    hello(requestId, nonce, source) {
      for (const fn of windowListeners.message || []) fn({ source: source || parent, data: { fsbCredentialSheet: 'hello', requestId, nonce } });
    },
    worker(message) {
      for (const fn of frame.port().listeners) fn(JSON.parse(JSON.stringify(message)));
    },
    disconnect() {
      for (const fn of frame.port().disconnects) fn();
    },
    blurWindow() { for (const fn of windowListeners.blur || []) fn({}); },
    cover(visible) { observer.callback([{ isVisible: visible, isIntersecting: true }]); },
    boxes,
    pinValue: (id) => boxes(id).map((box) => box.value).join(''),
    // A PIN row: each character goes to the first empty box, as typing
    // does when each digit moves focus on.
    type(id, text) {
      if (el(id).classList.contains('cx-pins')) {
        for (const ch of text) {
          const box = boxes(id).find((one) => !one.value);
          if (!box) break;
          box.focus();
          box.dispatchEvent(makeEvent('focus', { bubbles: false }));
          const event = makeEvent('keydown', { key: ch });
          box.dispatchEvent(event);
          if (event.defaultPrevented) continue;
          box.value = ch;
          box.dispatchEvent(makeEvent('input'));
        }
        return;
      }
      const input = el(id);
      input.focus();
      input.dispatchEvent(makeEvent('focus', { bubbles: false }));
      for (const ch of text) {
        const event = makeEvent('keydown', { key: ch });
        input.dispatchEvent(event);
        if (event.defaultPrevented) continue;
        input.value = input.value + ch;
        input.dispatchEvent(makeEvent('input'));
      }
    },
    key(id, key) { (el(id).classList.contains('cx-pins') ? boxes(id)[0] : el(id)).dispatchEvent(makeEvent('keydown', { key })); },
    // A key the document hears (Escape), wherever focus is.
    documentKey(key) {
      const event = makeEvent('keydown', { key });
      for (const fn of windowListeners['document:keydown'] || []) fn(event);
      return event;
    },
    tick(ms) {
      const target = clock.now + ms;
      for (;;) {
        // The earliest interval or timeout due by the target time.
        let due = null;
        for (const [id, timer] of intervals) if (timer.next <= target && (!due || timer.next < due.at)) due = { at: timer.next, id, timer, interval: true };
        for (const [id, timer] of timeouts) if (timer.at <= target && (!due || timer.at < due.at)) due = { at: timer.at, id, timer, interval: false };
        if (!due) break;
        clock.now = due.at;
        if (due.interval) due.timer.next += due.timer.ms;
        else timeouts.delete(due.id);
        due.timer.fn();
      }
      clock.now = target;
    },
    visible: (id) => !el(id).hidden && !el(id).closest('[hidden]'),
  };
  return frame;
}

function start(mode, extra) {
  const frame = makeFrame();
  frame.hello('r'.repeat(32), 'n'.repeat(48));
  frame.worker(Object.assign({ type: 'init', mode, site: 'example.com', client: 'Claude' }, extra || {}));
  return frame;
}

function checkFrame() {
  console.log('\n--- the frame ---');
  {
    const frame = makeFrame();
    check(frame.el('sheet').hidden, 'the sheet stays hidden until the worker says what to show');
    frame.hello('r'.repeat(32), 'n'.repeat(48), { postMessage() {} });
    check(frame.ports.length === 0, 'a hello from anything but the pill (the parent) is ignored');
    frame.hello('r'.repeat(32), 'n'.repeat(48));
    check(frame.ports.length === 1 && frame.port().name === 'fsb-credential-sheet'
        && JSON.stringify(frame.posted()) === JSON.stringify([{ type: 'ready', requestId: 'r'.repeat(32), nonce: 'n'.repeat(48) }]),
    'the pill\'s hello opens the sheet port and presents the request id and nonce');
    frame.worker({ type: 'refused', errorCode: 'untrusted_sender' });
    check(frame.port().disconnected && frame.el('sheet').hidden, 'a refused hello leaves nothing on screen');
    check(frame.parentMessages.some((m) => m && m.fsbCredentialSheet === 'again'), 'and with no other hello waiting, asks the pill to say hello again');
  }
  {
    // The page posts a hello first; the pill's comes while it is tried.
    const frame = makeFrame();
    frame.hello('j'.repeat(32), 'j'.repeat(48));
    frame.hello('r'.repeat(32), 'n'.repeat(48));
    frame.hello('r'.repeat(32), 'n'.repeat(48));
    check(frame.ports.length === 1, 'a hello that comes while another is tried waits its turn');
    frame.worker({ type: 'refused', errorCode: 'untrusted_sender' });
    check(frame.ports.length === 2 && frame.posted()[0].requestId === 'r'.repeat(32) && frame.posted()[0].nonce === 'n'.repeat(48),
      'once the page\'s hello is refused, the waiting one is tried');
    frame.worker({ type: 'init', mode: 'unlock', site: 'example.com', client: 'Claude', pinLength: 6 });
    check(!frame.el('sheet').hidden && frame.ports.length === 2, 'and the sheet opens, the same hello tried once only');
    frame.hello('x'.repeat(32), 'x'.repeat(48));
    check(frame.ports.length === 2, 'a connected sheet ignores later hellos');
    check(!frame.parentMessages.some((m) => m && m.fsbCredentialSheet === 'again'), 'nothing is asked of the pill when a hello worked');
  }
  {
    const frame = makeFrame();
    for (let i = 0; i < 20; i += 1) frame.hello(String(i).padStart(32, '0'), 'n'.repeat(48));
    let tried = 1;
    for (let i = 0; i < 20 && frame.port() && !frame.port().disconnected; i += 1) {
      frame.worker({ type: 'refused', errorCode: 'untrusted_sender' });
      if (frame.ports.length > tried) tried = frame.ports.length;
    }
    check(frame.ports.length === 9, 'at most 8 hellos wait while one is tried');
  }
  {
    const frame = start('unlock', { pinLength: 6, legacy: true, canType: true });
    const pin = frame.boxes('unlockPin')[0];
    check(frame.visible('modeUnlock') && !frame.visible('modeType') && !frame.visible('modeCreate'), 'unlock mode shows the PIN step only');
    check(frame.boxes('unlockPin').length === 6 && frame.boxes('unlockPin').every((box) => box.type === 'password' && box.inputMode === 'numeric'
        && box.autocomplete === 'off' && box.maxLength === 1 && box.getAttribute('aria-describedby') === 'unlockError'),
    'the PIN has one masked numeric box per digit, as many as the PIN has');
    check(frame.el('unlockPin').firstChild.getAttribute('role') === 'group' && frame.el('unlockPin').firstChild.getAttribute('aria-label') === 'Enter PIN',
      'the row is a group named Enter PIN');
    check(frame.visible('unlockOldPin') && frame.visible('typeInstead'), 'it names the old vault\'s PIN and offers typing instead');
    frame.type('unlockPin', '12a3456');
    const sent = frame.posted().filter((m) => m.type === 'unlock');
    check(sent.length === 1 && sent[0].pin === '123456' && frame.pinValue('unlockPin') === '', 'a complete PIN is sent once, digits only, and the boxes are cleared');
    frame.key('unlockPin', 'Enter');
    frame.el('unlockBtn').click();
    check(frame.posted().filter((m) => m.type === 'unlock').length === 1, 'Enter or Unlock afterwards sends nothing more');
    check(frame.el('unlockBtn').textContent === 'Unlocking...' && pin.disabled, 'while the worker checks, the field waits and the button says so');
    frame.worker({ type: 'unlock_failed', errorCode: 'vault_bad_pin', attemptsLeft: 4 });
    check(frame.el('unlockErrorText').textContent === 'Wrong PIN · tries left: 4' && !pin.disabled && frame.el('unlockBtn').textContent === 'Unlock',
      'a wrong PIN says how many tries are left, and the field takes another');
    check(frame.el('unlockError').getAttribute('role') === 'alert' && !frame.el('unlockError').hasAttribute('aria-live'),
      'the wrong-PIN line is read out');
    frame.worker({ type: 'unlock_failed', errorCode: 'vault_unlock_throttled', retryAfterMs: 30000 });
    check(frame.el('unlockErrorText').textContent === 'Too many tries · wait 30 s' && pin.disabled, 'too many tries: the field waits, with the seconds left');
    check(!frame.el('unlockError').hasAttribute('aria-live'), 'the pause is read out once');
    frame.tick(2000);
    check(frame.el('unlockErrorText').textContent === 'Too many tries · wait 28 s', 'the countdown follows the clock');
    check(frame.el('unlockError').getAttribute('aria-live') === 'off', 'and its seconds change on screen only, not read out every second');
    frame.tick(29000);
    check(!pin.disabled && frame.el('unlockError').hidden && !frame.el('unlockError').hasAttribute('aria-live'),
      'after the pause the field takes a PIN again, and the line is read out again next time');
    frame.el('forgotPin').click();
    check(frame.posted().slice(-1)[0].type === 'open_vault_page', '"Forgot PIN?" asks the worker to open the Vault page');
    frame.el('typeInstead').click();
    check(frame.posted().slice(-1)[0].type === 'type_instead', '"Type it here instead" asks the worker');
  }
  {
    const frame = start('unlock', { pinLength: 4, legacy: false, canType: false, retryAfterMs: 5000 });
    check(!frame.visible('typeInstead') && !frame.visible('unlockOldPin') && frame.boxes('unlockPin').length === 4, 'a card unlock offers no typing');
    check(frame.boxes('unlockPin').every((box) => box.disabled) && /wait 5 s/.test(frame.el('unlockErrorText').textContent), 'a sheet that opens during a pause counts it down');
  }
  {
    const frame = start('type', { canSave: true, locked: false });
    check(frame.visible('modeType') && frame.visible('saveRow') && !frame.visible('lockedNoSave') && !frame.visible('unlockInstead'),
      'type mode offers "Save to FSB vault"');
    frame.type('user', USER);
    frame.type('pw', SECRET);
    frame.key('pw', 'Enter');
    const submit = frame.posted().filter((m) => m.type === 'submit');
    check(submit.length === 1 && submit[0].username === USER && submit[0].password === SECRET && submit[0].save === true,
      'Sign in sends the login once, with the save choice');
    check(frame.el('user').value === '' && frame.el('pw').value === '', 'and clears the fields at once');
    frame.worker({ type: 'mode', mode: 'create', site: 'example.com', pinLength: 6 });
    check(frame.visible('modeCreate') && frame.boxes('newPin').length === 6 && frame.boxes('repeatPin').length === 6
        && frame.boxes('newPin').concat(frame.boxes('repeatPin')).every((box) => box.type === 'password'),
    'the create step asks for a new PIN twice, in masked digit boxes');
    frame.type('newPin', '135792');
    frame.type('repeatPin', '135790');
    check(!frame.posted().some((m) => m.type === 'create') && frame.visible('createError') && frame.pinValue('newPin') === ''
        && frame.pinValue('repeatPin') === '', 'PINs that do not match are not sent, and both rows clear');
    frame.type('newPin', '135792');
    frame.type('repeatPin', '135792');
    frame.key('repeatPin', 'Enter');
    const created = frame.posted().filter((m) => m.type === 'create');
    check(created.length === 1 && created[0].pin === '135792', 'matching PINs are sent once (Enter afterwards sends nothing more)');
  }
  {
    const frame = start('type', { canSave: false, locked: true });
    check(!frame.visible('saveRow') && frame.visible('lockedNoSave') && frame.visible('unlockInstead'), 'typing while locked says nothing is saved, and offers the PIN');
    frame.type('user', USER);
    frame.type('pw', SECRET);
    frame.el('signIn').click();
    check(frame.posted().filter((m) => m.type === 'submit')[0].save === false, 'and sends no save');
  }
  {
    const frame = start('type', { canSave: true });
    frame.type('user', USER);
    frame.type('pw', SECRET);
    frame.cover(false);
    check(frame.el('signIn').disabled && frame.visible('covered'), 'something drawn over the sheet disables Sign in');
    frame.cover(true);
    check(!frame.el('signIn').disabled, 'and it comes back once the sheet is clear');
    frame.blurWindow();
    check(frame.el('signIn').disabled && frame.visible('pause'), 'the page taking focus while typing pauses the sheet');
    frame.el('pause').click();
    check(!frame.el('signIn').disabled && !frame.visible('pause'), 'a click on the pause carries on');
    frame.el('cancelType').click();
    check(frame.posted().slice(-1)[0].type === 'cancel' && frame.el('pw').value === '', 'Cancel sends cancel and clears the fields');
  }
  {
    const frame = start('type', { fields: [
      { key: 'f0', role: 'identifier', label: 'Customer number' },
      { key: 'f1', role: 'identifier', label: 'Company ID' },
    ] });
    function prompt(key) {
      return frame.el(frame.el('typeField-' + key).getAttribute('aria-describedby')).querySelector('q').textContent;
    }
    check(prompt('f0') === 'Customer number' && prompt('f1') === 'Company ID',
      'each identifier has its own quoted and accessible site prompt');
  }
  {
    // The worker takes a PIN only as the page holds it: digits in a numeric
    // box, and every box of a split one. Sign in used to clear a shorter PIN,
    // which the worker then refused without a word.
    const frame = start('type', { fields: [{ key: 'f0', role: 'pin', secret: true, numeric: true, maxLength: 4, exact: true }] });
    frame.type('typeField-f0', '12a3');
    check(frame.el('typeField-f0').value === '123' && frame.el('signIn').disabled,
      'a letter in a numeric PIN is dropped, and three of four digits keep Sign in off');
    frame.type('typeField-f0', '4');
    check(frame.el('typeField-f0').value === '1234' && !frame.el('signIn').disabled, 'the fourth digit turns Sign in on');
    frame.el('signIn').click();
    const submit = frame.posted().filter((m) => m.type === 'submit');
    check(submit.length === 1 && JSON.stringify(submit[0].fields) === '[{"key":"f0","value":"1234"}]', 'and the whole PIN is sent');
  }
  {
    // A PIN box that is neither numeric nor split takes what is typed, as before.
    const frame = start('type', { fields: [{ key: 'f0', role: 'pin', secret: true, maxLength: 8 }] });
    frame.type('typeField-f0', 'ab1');
    check(frame.el('typeField-f0').value === 'ab1' && !frame.el('signIn').disabled, 'a PIN of letters is kept where the page allows them');
  }
  {
    const frame = start('create', { pinLength: 6 });
    frame.el('notNow').click();
    check(frame.posted().slice(-1)[0].type === 'not_now', 'Not now sends not_now');
    frame.type('newPin', '12');
    frame.disconnect();
    check(frame.pinValue('newPin') === '' && frame.el('savePin').disabled, 'a closed port clears every field and turns the buttons off');
  }
  {
    const frame = start('unlock', { pinLength: 6 });
    frame.worker({ type: 'unlock_failed', errorCode: 'vault_unavailable' });
    frame.worker({ type: 'mode', mode: 'type', canSave: true });
    frame.worker({ type: 'mode', mode: 'create', pinLength: 6 });
    check(frame.missingKeys.length === 0, `every string the frame shows is an English catalog message${frame.missingKeys.length ? ': ' + frame.missingKeys.join('; ') : ''}`);
  }
  {
    const catalogs = ['en', 'es', 'de', 'fr', 'nb', 'pt_BR', 'id', 'vi', 'ru', 'he', 'ar', 'ja', 'ko', 'zh_CN', 'zh_TW'].map((l) => JSON.parse(read(`extension/_locales/${l}/messages.json`)));
    const keyed = [...HTML.matchAll(/data-i18n="([^"]+)"[^>]*>([^<]*)</g)].map((m) => [m[1], m[2]]);
    const attrKeys = [...HTML.matchAll(/data-i18n-attr="([^"]+)"/g)].flatMap((m) => m[1].split(',').map((pair) => pair.split(':')[1]));
    const missing = keyed.filter(([key, english]) => !EN[key] || EN[key].message !== english).map(([key]) => key)
      .concat(attrKeys.filter((key) => !EN[key]))
      .concat([...keyed.map(([k]) => k), ...attrKeys].filter((key) => catalogs.some((cat) => !cat[key])));
    check(missing.length === 0, `every key in the sheet is in all 8 catalogs with its English${missing.length ? ': ' + missing.join(', ') : ''}`);
    check(!/toAdd|modeAdd|continueAdd|stillMissing/.test(HTML + SHEET_JS + CSS), 'nothing of the sheet\'s old add-and-retry mode is left');
    const sha = (s) => 'copy_' + crypto.createHash('sha256').update(s).digest('hex').slice(0, 10);
    check(HTML.includes('data-i18n="' + sha('Save to FSB vault') + '"'), 'the save switch reads "Save to FSB vault"');
  }
  {
    check(/\.os-btn \{[^}]*height: 44px;/.test(CSS) && /\.cx-in \{[^}]*height: 44px;/.test(CSS) && /\.cx-alt \{[^}]*min-height: 44px;/.test(CSS)
        && /\.cx-pins \.pin-digit \{[^}]*height: 44px;/.test(CSS), 'fields, PIN digit boxes, buttons and links are 44px tall');
    check(/@media \(prefers-reduced-motion: reduce\) \{ \.cx-pins \.pin-digit \{ transition: none; \} \}/.test(CSS), 'the PIN digit boxes honour reduced motion');
    check(/\.cx-eye \{[^}]*position: relative;[^}]*width: 30px; height: 30px;/.test(CSS) && /\.cx-eye::before \{ content: ''; position: absolute; inset: -7px; \}/.test(CSS),
      'the 30px eye button takes clicks over a 44px square');
    check(/\.cx-tg \{[^}]*position: relative; width: 30px; height: 18px;/.test(CSS) && /\.cx-tg::before \{ content: ''; position: absolute; inset: -13px -7px; \}/.test(CSS)
        && /\.cx-save \{[^}]*min-height: 44px;/.test(CSS), 'the 30 by 18 save switch too, in a row 44px tall');
    check(/\.os-btn:focus-visible \{ outline: 2px solid #ffb45c;/.test(CSS) && /\.cx-alt:focus-visible \{ outline: 2px solid #ffb45c;/.test(CSS),
      'buttons and links keep a visible focus ring');
    check(/@media \(prefers-reduced-motion: reduce\) \{ \.os-pad, \.cx-pause \{ animation: none; \} \}/.test(CSS), 'the sheet honours reduced motion');
    check(!/console\./.test(SHEET_JS + PIN_JS) && !/localStorage|sessionStorage|chrome\.storage/.test(SHEET_JS + PIN_JS), 'the frame logs and stores nothing');
    const PILL = read('extension/content/vault-pill.js');
    const listener = PILL.slice(PILL.indexOf("  window.addEventListener('message', function (event) {"));
    check(/var MAX_HELLOS = 10;/.test(PILL) && /if \(ask\.hellos >= MAX_HELLOS\) return;\n\s+ask\.hellos \+= 1;/.test(PILL)
        && /postMessage\(\{ fsbCredentialSheet: 'hello', requestId: ask\.requestId, nonce: ask\.nonce \}, ask\.origin\)/.test(PILL),
    'the pill says hello again, to the frame\'s own origin, 10 times at most');
    check(listener.indexOf('if (!frame || event.source !== frame.contentWindow) return;') >= 0
        && listener.indexOf('if (!frame || event.source !== frame.contentWindow) return;') < listener.indexOf("data.fsbCredentialSheet === 'again'"),
    'and only when its own frame asks');
  }
}

// ---- the card step ----
const CARD_META = { id: 'a'.repeat(32), title: 'Travel card', cardBrand: 'visa', last4: '1111', expiryMonth: '08', expiryYearLast2: '31' };
const CARD_META_2 = { id: 'b'.repeat(32), title: '', cardBrand: 'mastercard', last4: '4444', expiryMonth: '11', expiryYearLast2: '29' };
const CARD_NUMBER = '4111111111111111';

function checkCardFrame() {
  console.log('\n--- the frame: card mode ---');
  {
    const frame = start('card', { locked: false, pick: false, cards: [CARD_META] });
    check(frame.visible('modeCard') && !frame.visible('modeUnlock') && !frame.visible('modeType') && !frame.visible('modeCreate'),
      'card mode shows the card step only');
    check(frame.el('siteCard').textContent === 'example.com' && frame.visible('cardOne') && !frame.visible('cardPick')
        && !frame.visible('cardPinStep') && !frame.visible('cardNone') && !frame.visible('cardLinks'), 'it names the merchant and the one card');
    const forReaders = frame.el('cardOneLine').querySelector('.cx-sr');
    check(frame.el('cardOneBrand').textContent === 'VISA' && frame.el('cardOneTitle').textContent === 'Travel card'
        && frame.el('cardOneLine').textContent === 'Visa •••• 1111 · 08/31' && forReaders && forReaders.textContent === 'Visa ',
    'the card row: brand mark, title, last 4 and expiry; under a title of its own, the brand is named for screen readers, as the mark is hidden from them');
    check(frame.el('cardGo').textContent === 'Fill card' && frame.el('cardGo').disabled && frame.el('declineCard').textContent === 'Decline',
      'Decline and Fill card, which starts disabled');
    check(frame.document.activeElement === frame.el('declineCard'), 'focus starts on Decline, so Enter never fills a card');
    frame.tick(699);
    frame.el('cardGo').click();
    check(frame.el('cardGo').disabled && !frame.posted().some((m) => m.type === 'fill'), 'at 699 ms Fill card still takes no click');
    frame.tick(1);
    check(!frame.el('cardGo').disabled, 'it arms 700 ms after the card is on screen');
    frame.cover(false);
    check(frame.el('cardGo').disabled && frame.visible('covered'), 'something drawn over the sheet disables it');
    frame.cover(true);
    check(frame.el('cardGo').disabled, 'and once the sheet is clear again it waits another 700 ms');
    frame.tick(700);
    frame.blurWindow();
    check(!frame.el('cardGo').disabled && !frame.visible('pause'), 'nothing is typed in this step, so the page taking focus does not pause it');
    frame.el('cardGo').click();
    const fills = frame.posted().filter((m) => m.type === 'fill');
    check(fills.length === 1 && JSON.stringify(fills[0]) === JSON.stringify({ type: 'fill', cardId: CARD_META.id }),
      'Fill card sends the card id once, and nothing else');
    check(frame.el('cardGo').disabled && frame.el('declineCard').disabled, 'while the worker fills, both buttons wait');
    frame.worker({ type: 'refused', errorCode: 'not_armed' });
    check(frame.el('cardGo').disabled, 'a click the worker found too early arms the button again');
    frame.tick(700);
    check(!frame.el('cardGo').disabled, 'after another 700 ms');
  }
  {
    const frame = start('card', { locked: false, pick: true, cards: [CARD_META, CARD_META_2] });
    const list = frame.el('cardList');
    const radios = list.querySelectorAll('input');
    const rows = list.querySelectorAll('label');
    check(frame.visible('cardPick') && !frame.visible('cardOne') && radios.length === 2
        && radios.every((radio) => radio.type === 'radio' && radio.name === 'card' && !radio.checked),
    'no card named: "Choose a card" lists the saved cards as radio buttons, none chosen for the user');
    check(list.getAttribute('role') === 'radiogroup' && list.getAttribute('aria-labelledby') === 'cardPickLabel'
        && frame.el('cardPickLabel').textContent === 'Choose a card', 'the list is a radio group named by its heading');
    check(rows.every((row) => row.classList.contains('cx-in') && row.classList.contains('cx-pick'))
        && rows[1].textContent.includes('Mastercard') && rows[1].textContent.includes('•••• 4444 · 11/29')
        && rows[1].querySelector('.cx-brand').textContent === 'MC' && !rows[1].querySelector('.cx-sr'),
    'each row is a 44px field showing brand, title (the brand when untitled, so nothing more is read), last 4 and expiry');
    frame.tick(700);
    check(frame.el('cardGo').disabled, 'Fill card waits for a choice');
    radios[1].click();
    check(!frame.el('cardGo').disabled && rows[1].classList.contains('chosen') && !rows[0].classList.contains('chosen'),
      'choosing a card arms it, and marks the chosen row');
    check(!rows[1].classList.contains('focus') && /\.cx-in\.focus, \.cx-in\.chosen \{/.test(CSS)
        && /\.cx-pick:has\(input:focus-visible\) \{ outline: 2px solid #ffb45c;/.test(CSS),
    'the chosen row is tinted, and keyboard focus on a row draws a ring of its own, so the two are told apart');
    frame.el('cardGo').click();
    check(frame.posted().filter((m) => m.type === 'fill')[0].cardId === CARD_META_2.id, 'the chosen card is the one sent');
  }
  {
    const frame = start('card', { locked: false, pick: true, cards: [CARD_META] });
    check(frame.el('cardList').querySelectorAll('input')[0].checked, 'a list of one card has it chosen');
    frame.tick(700);
    check(!frame.el('cardGo').disabled, 'so Fill card arms on its own');
  }
  {
    const frame = start('card', { locked: false, pick: true, cards: [] });
    check(frame.visible('cardNone') && frame.el('cardNone').textContent === 'No cards are saved in your FSB vault.'
        && !frame.visible('cardGo') && !frame.visible('cardPick') && !frame.visible('cardOne') && frame.el('declineCard').textContent === 'Close',
    'no cards saved: the step says so, with only Close');
    frame.el('declineCard').click();
    check(frame.posted().slice(-1)[0].type === 'cancel', 'Close ends the ask');
  }
  {
    const frame = start('card', { locked: true, pinLength: 6, legacy: false });
    const pin = frame.boxes('cardPin')[0];
    check(frame.visible('cardPinStep') && frame.visible('cardPinNote') && !frame.visible('cardOldPin') && !frame.visible('cardOne')
        && !frame.visible('cardPick') && frame.visible('forgotPinCard') && frame.el('cardPinNote').textContent === 'Enter your FSB vault PIN to fill it',
    'locked: the vault PIN comes first, in the card step');
    check(frame.boxes('cardPin').length === 6 && frame.boxes('cardPin').every((box) => box.type === 'password' && box.inputMode === 'numeric'
        && box.autocomplete === 'off' && box.maxLength === 1), 'one masked numeric box per digit, as many as the PIN has');
    check(frame.el('cardGo').textContent === 'Unlock' && frame.document.activeElement === pin, 'its button says Unlock, and focus starts in the first box');
    frame.type('cardPin', '24a6810');
    const sent = frame.posted().filter((m) => m.type === 'unlock');
    check(sent.length === 1 && sent[0].pin === '246810' && frame.pinValue('cardPin') === '' && frame.el('cardGo').textContent === 'Unlocking...',
      'a complete PIN is sent once, digits only, and the boxes are cleared');
    frame.key('cardPin', 'Enter');
    check(frame.posted().filter((m) => m.type === 'unlock').length === 1, 'Enter afterwards sends nothing more');
    frame.worker({ type: 'unlock_failed', errorCode: 'vault_bad_pin', attemptsLeft: 4 });
    check(frame.el('cardErrorText').textContent === 'Wrong PIN · tries left: 4' && frame.visible('cardError') && !pin.disabled
        && frame.el('cardGo').textContent === 'Unlock' && frame.el('unlockError').hidden, 'a wrong PIN shows its line in the card step');
    frame.worker({ type: 'unlock_failed', errorCode: 'vault_unlock_throttled', retryAfterMs: 30000 });
    check(frame.el('cardErrorText').textContent === 'Too many tries · wait 30 s' && pin.disabled, 'too many tries: the field waits, counting down');
    frame.tick(31000);
    check(!pin.disabled && frame.el('cardError').hidden, 'then takes a PIN again');
    frame.el('forgotPinCard').click();
    check(frame.posted().slice(-1)[0].type === 'open_vault_page', '"Forgot PIN?" opens the Vault page');
    frame.worker({ type: 'mode', mode: 'card', site: 'example.com', locked: false, pick: false, cards: [CARD_META] });
    check(!frame.visible('cardPinStep') && !frame.visible('cardLinks') && frame.visible('cardOne') && frame.el('cardGo').textContent === 'Fill card'
        && frame.el('cardGo').disabled && frame.pinValue('cardPin') === '', 'once the vault opens, the same step shows the card, Fill card not yet armed');
    frame.tick(700);
    check(!frame.el('cardGo').disabled, 'and arms 700 ms later');
    frame.blurWindow();
    check(!frame.visible('pause') && !frame.el('cardGo').disabled, 'with the PIN behind it, the page taking focus no longer pauses the step');
  }
  {
    // Every phase the worker sends has a view in the pill; any other
    // phase would take the pill away without a word.
    const FILL = read('extension/vault/vault-fill.js');
    const PILL = read('extension/content/vault-pill.js');
    const sent = [...new Set([...FILL.matchAll(/phase: '([a-z_]+)'/g)].map((m) => m[1]))].filter((phase) => phase !== 'exit');
    const missing = sent.filter((phase) => !PILL.includes(`case '${phase}':`));
    check(sent.includes('declined') && sent.includes('payments_off') && sent.includes('no_cards') && missing.length === 0,
      `every phase vault-fill.js sends has a view in the pill${missing.length ? ': missing ' + missing.join(', ') : ''}`);
    check(/case 'declined':\n\s+return \{ mode: 'text', tone: '', text: ov\('entry_vault_declined', 'Declined · nothing filled'\)/.test(PILL)
        && /case 'payments_off':\n\s+return \{ mode: 'text', tone: 'guard', text: ov\('entry_vault_payments_off', 'Not filled · saved cards are off'\)/.test(PILL)
        && /case 'no_cards':\n\s+return \{ mode: 'text', tone: 'guard', text: ov\('entry_vault_no_cards', 'Not filled · no cards saved'\)/.test(PILL),
    'a declined card says so, and the switch being off or no card saved shows as a refusal');
    const missingKeys = ['entry_vault_declined', 'entry_vault_payments_off', 'entry_vault_no_cards']
      .filter((key) => ['en', 'es', 'de', 'fr', 'nb', 'pt_BR', 'id', 'vi', 'ru', 'he', 'ar', 'ja', 'ko', 'zh_CN', 'zh_TW'].some((l) => !JSON.parse(read(`extension/_locales/${l}/messages.json`))[key]));
    check(missingKeys.length === 0, 'their lines are in all 8 catalogs');
  }
  {
    const frame = start('card', { locked: true, pinLength: 4, legacy: true, retryAfterMs: 5000 });
    check(frame.visible('cardOldPin') && !frame.visible('cardPinNote') && frame.boxes('cardPin').length === 4
        && frame.boxes('cardPin').every((box) => box.disabled) && /wait 5 s/.test(frame.el('cardErrorText').textContent),
    'FSB 0.9.95\'s PIN is named, and a pause already under way counts down');
  }
  {
    const frame = start('card', { locked: false, pick: false, cards: [CARD_META] });
    const event = frame.documentKey('Escape');
    check(event.defaultPrevented && frame.posted().slice(-1)[0].type === 'cancel', 'Escape declines a card fill');
    const typing = start('type', { canSave: true });
    typing.documentKey('Escape');
    check(!typing.posted().some((m) => m.type === 'cancel'), 'and only a card fill');
  }
  {
    const frame = start('card', { locked: true, pinLength: 6 });
    frame.worker({ type: 'unlock_failed', errorCode: 'vault_unavailable' });
    frame.worker({ type: 'unlock_failed', errorCode: 'invalid_request' });
    frame.worker({ type: 'mode', mode: 'card', locked: false, pick: true, cards: [CARD_META, CARD_META_2, { id: 'c'.repeat(32), cardBrand: 'unknown', last4: '0005' }] });
    frame.worker({ type: 'mode', mode: 'card', locked: false, pick: true, cards: [] });
    check(frame.missingKeys.length === 0, `every string the card step shows is an English catalog message${frame.missingKeys.length ? ': ' + frame.missingKeys.join('; ') : ''}`);
    check(!JSON.stringify(frame.posted()).includes(CARD_NUMBER) && !frame.document.body.innerHTML.includes(CARD_NUMBER),
      'the sheet never holds a card number: it is sent metadata only');
  }
  {
    const frame = start('card', { locked: false, pick: true, cards: [{ id: 'c'.repeat(32), title: '', cardBrand: 'unknown', last4: '0005', expiryMonth: '', expiryYearLast2: '' }] });
    const row = frame.el('cardList').querySelector('label');
    check(row.querySelector('b').textContent === 'Card' && row.textContent.endsWith('•••• 0005') && row.querySelector('.cx-brand').hidden,
      'a card with no title or known brand reads "Card", with no brand mark and no expiry it does not have');
    const one = start('card', { locked: false, pick: false, cards: [{ id: 'c'.repeat(32), title: '', cardBrand: 'unknown', last4: '0005' }] });
    check(one.el('cardOneTitle').textContent === 'Card' && one.el('cardOneTitle').getAttribute('data-i18n-live') === 'panel_be3702e3f1'
        && one.el('cardOneBrand').hidden, '"Card" follows a language change');
    one.worker({ type: 'mode', mode: 'card', locked: false, pick: false, cards: [CARD_META] });
    check(one.el('cardOneTitle').textContent === 'Travel card' && !one.el('cardOneBrand').hidden && !one.el('cardOneTitle').hasAttribute('data-i18n-live')
        && !one.el('cardOneTitle').hasAttribute('data-i18n-en'), 'a title shown in its place is the user\'s own text, which a language change leaves alone');
  }
  {
    const cardRules = CSS.split('\n').filter((line) => /^\.cx-(card|brand|cards|pick)/.test(line));
    check(cardRules.length === 9 && cardRules.every((line) => !/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i.test(line)),
      'the card rows add layout only, no colour of their own');
    check(/\.cx-cards \{[^}]*max-height: 252px; overflow-y: auto;/.test(CSS) && /\.cx-pick \{[^}]*flex: none;/.test(CSS),
      'a long list scrolls inside the sheet, each row keeping its 44px');
  }
}

function checkChooseFrame() {
  console.log('\n--- the frame: choose mode ---');
  const LOGINS = [
    { id: 'item_1', title: 'Work', username: 'ana@work.example', group: 'Office' },
    { id: 'item_2', title: '', username: 'ana', group: '' },
    { id: '', title: 'no id' },
    { id: 'item_3', title: '<b>x</b>', username: 7, group: null }
  ];
  const frame = start('choose', { logins: LOGINS });
  const list = frame.el('loginList');
  const radios = list.querySelectorAll('input');
  const rows = list.querySelectorAll('label');
  check(frame.visible('modeChoose') && !frame.visible('modeUnlock') && !frame.visible('modeType') && !frame.visible('modeCard')
      && frame.el('siteChoose').textContent === 'example.com', 'choose mode shows its own step, and names the site');
  check(radios.length === 3 && radios.every((radio) => radio.type === 'radio' && radio.name === 'login' && !radio.checked),
    'each saved login is a radio button and none is chosen for the user; one with no id is left out');
  check(rows[0].textContent === 'Workana@work.example · Office' && rows[1].textContent === 'ana' && rows[2].textContent === '<b>x</b>'
      && rows[2].querySelectorAll('b').length === 1, 'a row shows the title, user name and group as plain text, and the user name when untitled');
  check(list.getAttribute('role') === 'radiogroup' && frame.el(list.getAttribute('aria-labelledby')).textContent === 'Which account?'
      && frame.document.activeElement === radios[0], 'the group is named by its question, and focus starts on the first login');
  radios[1].click();
  frame.tick(699);
  frame.el('chooseGo').click();
  check(frame.el('chooseGo').disabled && !frame.posted().some((m) => m.type === 'choose'), 'at 699 ms Sign in takes no click');
  frame.tick(1);
  check(!frame.el('chooseGo').disabled && rows[1].classList.contains('chosen') && !rows[0].classList.contains('chosen'), 'it arms 700 ms after the list is on screen');
  frame.cover(false);
  check(frame.el('chooseGo').disabled && frame.visible('covered'), 'something drawn over the sheet disables it');
  frame.cover(true);
  frame.tick(700);
  frame.el('chooseGo').click();
  const chosen = frame.posted().filter((m) => m.type === 'choose');
  check(chosen.length === 1 && JSON.stringify(chosen[0]) === JSON.stringify({ type: 'choose', itemId: 'item_2' }), 'Sign in sends the id of the chosen login, and nothing else');
  check(frame.el('chooseGo').disabled && radios.every((radio) => radio.disabled), 'while the worker fills, nothing else can be picked');
  frame.worker({ type: 'refused', errorCode: 'not_armed' });
  check(frame.el('chooseGo').disabled, 'a click the worker found too early arms the button again');
  frame.tick(700);
  check(!frame.el('chooseGo').disabled, 'after another 700 ms');
  frame.el('typeInsteadChoose').click();
  check(frame.posted().slice(-1)[0].type === 'type_instead', 'a login that is not in the list can be typed instead');
  const other = start('choose', { logins: LOGINS });
  other.el('cancelChoose').click();
  check(other.posted().slice(-1)[0].type === 'cancel', 'Cancel ends the ask');
  const unlocked = start('unlock', { pinLength: 6 });
  unlocked.worker({ type: 'mode', mode: 'choose', site: 'example.com', logins: LOGINS });
  check(unlocked.visible('modeChoose') && !unlocked.visible('modeUnlock') && unlocked.el('chooseGo').disabled, 'the list also follows an unlock');
}

let finished = false;
process.on('exit', (code) => {
  if (finished || code !== 0) return;
  console.error('  FAIL: the run stopped before its last check (a fill never settled)');
  process.exitCode = 1;
});

async function run() {
  await checkPort();
  await checkUnlock();
  await checkTypeAndCreate();
  await checkEndings();
  checkFrame();
  checkCardFrame();
  checkChooseFrame();
  finished = true;
  console.log(`\nvault-credential-sheet: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
