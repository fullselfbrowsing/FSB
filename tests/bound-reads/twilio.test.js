'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const slug = 'twilio.get_current_user';
const site = 'https://www.twilio.com';
const accountUrl = site + '/console/api/navigation/rpc?name=account&args=%7B%7D';
const csrfUrl = site + '/api/csrf';
const settingsUrl = site + '/console/account/api/v2/settings';
const sid = 'AC' + '0a'.repeat(16);
const parentSid = 'AC' + '1b'.repeat(16);
const csrf = 'fixture-csrf-value';
const authToken = 'fixture-master-auth-token';

// The account fields that the Console's scripts read, plus values that must stay in the page.
const account = { sid, friendlyName: 'Fixture project', isTrial: false, isSuspended: false, parentAccount: null,
  hasSubaccounts: true, balance: { currencySymbol: '$', currencyValue: '12.50' }, authToken };
const settings = { status: 'active', pendingClosure: false, authToken };
const other = { ...account, sid: parentSid, friendlyName: 'Other project' };

// The masthead's account switcher. Its closed menu stays in the page, and it lists no accounts for a subaccount.
// Other parts of the page have titles and checked controls too.
function switcher({ sid: shownSid, friendlyName, parentAccount }) {
  const item = (value, name, checked) => `<button role="menuitemradio" data-testid="${value}" aria-checked="${checked}"><span>${name}</span></button>`;
  return '<div id="root"><h1 title="Fixture heading">Overview</h1><button role="switch" data-testid="fixture-switch" aria-checked="true"></button>'
    + '<div data-testid="account-switcher"><div><span><span>'
    + `<div><span title="${parentAccount ? 'Subaccount' : 'Main account'}">${friendlyName}</span></div><button><span>Switch accounts</span></button></span></span>`
    + '<div role="menu" hidden><div>' + (parentAccount ? '<button role="menuitem">Go back to main account</button>'
      : item('AC' + '3d'.repeat(16), 'Third project', false) + item(shownSid, friendlyName, true)) + '</div></div></div></div></div>';
}

function openConsole({ rpc = { json: { result: account } }, token = { json: { csrf } }, details = { json: settings }, shown = account, ...options } = {}) {
  const answers = { [accountUrl]: rpc, [csrfUrl]: token, [settingsUrl]: details };
  return createBoundReadPage({
    app: 'twilio', url: 'https://console.twilio.com/us1/develop', localStorage: { accountSid: sid, userSid: 'US' + '2c'.repeat(16) },
    html: switcher(shown), secrets: [csrf, authToken], respond: ({ url }) => answers[url], ...options
  });
}

test('The current account comes from the requests of the Console itself', async () => {
  const { result, requests } = await openConsole().checkGuards(slug);
  assert.deepEqual(result.data, { account: {
    sid, friendly_name: 'Fixture project', status: 'active', type: 'Full', owner_account_sid: sid
  } });
  const sent = { source: 'page', method: 'GET', body: null, credentials: 'include', mode: 'cors', redirect: 'manual' };
  assert.deepEqual(requests, [
    { ...sent, url: csrfUrl, headers: { Accept: 'application/json' } },
    { ...sent, url: settingsUrl, headers: { Accept: 'application/json', 'x-target-region': 'us1', 'x-twilio-csrf': csrf } },
    { ...sent, url: accountUrl, headers: { Accept: 'application/json', 'x-target-region': 'us1' } }
  ]);
});

test('Trial, suspended, closing, closed and subaccounts keep their own values', async () => {
  for (const [fields, details, expected] of [
    [{ isTrial: true }, {}, { type: 'Trial' }],
    [{ isSuspended: true }, { status: 'suspended' }, { status: 'suspended' }],
    // Without the settings a closed account would look active.
    [{ parentAccount: undefined }, { status: 'closed' }, { status: 'closed' }],
    [{}, { status: 'pending_closure' }, { status: 'pending_closure' }],
    // The Console does not treat an account with this flag as active, whatever its status says.
    [{}, { pendingClosure: true }, { status: 'pending_closure' }],
    [{ isSuspended: true }, { status: 'suspended', pendingClosure: true }, { status: 'suspended' }],
    [{ parentAccount: { sid: parentSid, friendlyName: 'Parent' } }, {}, { owner_account_sid: parentSid }]
  ]) {
    const page = openConsole({ rpc: { json: { result: { ...account, ...fields } } }, details: { json: { result: { ...settings, ...details } } },
      shown: { ...account, ...fields } });
    assert.deepEqual((await page.invoke(slug)).result.data.account,
      { sid, friendly_name: 'Fixture project', status: 'active', type: 'Full', owner_account_sid: sid, ...expected });
  }
});

test('A session without a sign-in is reported as signed out', async () => {
  for (const options of [{ details: { type: 'opaqueredirect' } }, { details: { status: 401 } }, { rpc: { type: 'opaqueredirect' } }]) {
    const { result } = await openConsole({ localStorage: {}, html: '<div id="root"></div>', ...options }).invoke(slug);
    assert.deepEqual([result.success, result.code, result.data], [false, 'RECIPE_LOGGED_OUT', undefined]);
  }
});

test('An account that this tab does not show is refused', async () => {
  const subaccount = { ...account, parentAccount: { sid: parentSid } };
  const cases = {
    'the session has another account': { rpc: { json: { result: other } } },
    'no stored account': { localStorage: {} },
    'another stored account': { localStorage: { accountSid: parentSid } },
    // Another tab changed the session and the stored SID. This tab has not loaded its account again.
    'a stale tab': { shown: other },
    'a stale tab on an account of the same name': { shown: { ...account, sid: parentSid } },
    'a stale tab on a subaccount that has the name of a main account': { shown: { ...subaccount, sid: parentSid } },
    'a stale tab on a main account that has the name of a subaccount': { shown: { ...account, sid: parentSid }, rpc: { json: { result: subaccount } } },
    'a stale tab on a subaccount': { shown: { ...subaccount, sid: parentSid, friendlyName: 'Other project' }, rpc: { json: { result: subaccount } } },
    'a page without the account switcher': { html: '<div id="root"><h1>Fixture project</h1></div>' },
    'a switcher that failed to load': { html: '<div data-testid="account-switcher"><span>Error loading account switcher</span></div>' }
  };
  for (const [name, options] of Object.entries(cases)) {
    const { result } = await openConsole(options).invoke(slug);
    assert.deepEqual([result.success, result.reason, result.data], [false, 'twilio-account-mismatch', undefined], name);
  }
});

test('The status never comes from another account', async () => {
  // The account that the session holds at each request, when another tab switches it. This tab shows the first one.
  const answers = held => ({ [accountUrl]: { json: { result: held } }, [csrfUrl]: { json: { csrf } },
    [settingsUrl]: { json: { status: held === account ? 'active' : 'closed' } } });
  for (const session of [[account, account, other], [account, other, other], [other, other, account]]) {
    let sent = 0;
    const page = openConsole({
      isolatedGlobals: { localStorage: { getItem: () => session[Math.min(sent, 2)].sid } },
      respond: ({ url }, index) => { sent = index + 1; return answers(session[index])[url]; }
    });
    for (const tier of ['T1b', 'T1a']) {
      sent = 0;
      const { result } = await page.run(slug, {}, { tier });
      assert.deepEqual([result.success, result.reason, result.data], [false, 'twilio-account-mismatch', undefined], session.map(held => held.sid).join());
    }
  }

  // The Console trusts the account's own flag and sends no settings request for a suspended account.
  for (const [isSuspended, status] of [[true, 'active'], [false, 'suspended']]) {
    const { result } = await openConsole({ rpc: { json: { result: { ...account, isSuspended } } }, details: { json: { status } } }).invoke(slug);
    assert.deepEqual([result.success, result.reason, result.data], [false, 'twilio-account-status-mismatch', undefined]);
  }
});

test('Malformed answers and failed steps never become an account', async () => {
  const shape = 'twilio-account-shape-mismatch';
  const session = 'twilio-session-shape-mismatch';
  const status = 'twilio-account-status-unavailable';
  const accounts = [null, [account], { ...account, sid: 'AC1' }, { ...account, sid: 'US' + '0a'.repeat(16) }, { ...account, friendlyName: null },
    { ...account, isTrial: undefined }, { ...account, parentAccount: {} }, { ...account, parentAccount: { sid: 'Parent' } }];
  // As text, because the test page answers { json: null } with an empty object.
  const body = json => ({ text: JSON.stringify(json), headers: { 'Content-Type': 'application/json' } });
  const cases = [
    ...accounts.map(value => [{ rpc: { json: { result: value } } }, shape]),
    ...[null, account, { error: { code: 500, message: 'Fixture' } }].map(json => [{ rpc: body(json) }, shape]),
    ...[null, {}, { csrf: '' }, { csrf: 7 }].map(json => [{ token: body(json) }, session]),
    ...[null, [], {}, { status: '' }, { status: 2 }, { result: { status: null } },
      { status: 'error', message: 'Fixture' }, { result: { status: 'fail' } }].map(json => [{ details: body(json) }, status])
  ];
  for (const [options, reason] of cases) {
    const { result } = await openConsole(options).invoke(slug);
    assert.deepEqual([result.success, result.reason, result.data], [false, reason, undefined], JSON.stringify(options));
  }
  for (const [options, code] of [
    [{ token: { status: 503 } }, 'RECIPE_HTTP_5XX'], [{ details: { status: 403 } }, 'RECIPE_FORBIDDEN'], [{ rpc: { status: 503 } }, 'RECIPE_HTTP_5XX']
  ]) {
    const { result } = await openConsole(options).invoke(slug);
    assert.deepEqual([result.success, result.code, result.data], [false, code, undefined]);
  }
});

test('The contract refuses arguments and every other name of the account route', async () => {
  const page = openConsole();
  for (const tier of ['T1b', 'T1a']) {
    const { result, requests } = await page.run(slug, { sid: parentSid }, { tier });
    assert.deepEqual([result.code, requests.length], ['RECIPE_SCHEMA_INVALID', 0]);
  }

  const { requests: rules } = page.handlers[slug].boundRead;
  const allowed = url => !!globalThis.FsbPageKit.matchRequest(rules, { url }, 'https://console.twilio.com');
  assert.equal(allowed(accountUrl), true);
  for (const url of [
    // The Console changes the session's account with this GET.
    accountUrl.replace('name=account&args=%7B%7D', 'name=currentAccountSet&args=' + encodeURIComponent(JSON.stringify({ currentAccountSid: sid }))),
    accountUrl + '&name=currentAccountSet', accountUrl.replace('%7B%7D', '%7B%22a%22%3A1%7D'), accountUrl.split('?')[0],
    // This route returns the account's master credential.
    site + '/console/api/v2/projects/info', settingsUrl + '/enable-one-console'
  ]) assert.equal(allowed(url), false, url);
});
