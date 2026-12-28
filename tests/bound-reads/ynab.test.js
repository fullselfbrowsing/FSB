'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const origin = 'https://app.ynab.com';
const planId = '0a1b2c3d-1111-4222-8333-444455556666';
const token = 'fixture-session-token';
const deviceId = '99999999-aaaa-4bbb-8ccc-dddddddddddd';
const live = { is_tombstone: false };
const clone = value => JSON.parse(JSON.stringify(value));

const monthRow = month => ({ id: `mb/${month}/${planId}`, month: month + '-01', note: null, ...live });
const monthTotal = (month, values) => ({ id: `mbc/${month}/${planId}`, entities_monthly_budget_id: `mb/${month}/${planId}`, ...live,
  immediate_income: 0, budgeted: 0, cash_outflows: 0, credit_outflows: 0, available_to_budget: 0, age_of_money: null, ...values });
const assigned = (month, category, budgeted) => ({ id: `mcb/${month}/${category}`, entities_subcategory_id: category, budgeted, ...live });
const spent = (month, category, values) => ({ id: `mcbc/${month}/${category}`, ...live, ...values,
  entities_monthly_subcategory_budget_id: `mcb/${month}/${category}` });
const category = (id, name, values) => ({ id, name, entities_master_category_id: 'group-food', is_hidden: null, goal_type: null,
  goal_target_amount: 0, monthly_funding: 0, ...live, ...values });
const transaction = (id, date, amount, values) => ({ id, date, amount, memo: null, cleared: 'Uncleared', accepted: true, flag: null,
  entities_account_id: 'account-cash', entities_payee_id: null, entities_subcategory_id: null, transfer_account_id: null,
  imported_payee: null, original_imported_payee: null, imported_date: null, ynab_id: null, matched_transaction_id: null, source: null,
  ...live, ...values });
const splitLine = (id, parent, amount, values) => ({ id, entities_transaction_id: parent, amount, memo: null, entities_payee_id: null,
  entities_subcategory_id: null, transfer_account_id: null, ...live, ...values });
// One purchase, entered by hand and matched to its bank import. YNAB keeps both rows and links them.
const matchedPair = (id, bankId, date, amount) => {
  const bank = { cleared: 'Cleared', imported_payee: 'MARKET 1', original_imported_payee: 'MKT 0001', imported_date: date, ynab_id: `YNAB:${amount}:${date}:1` };
  return [transaction(bankId, date, amount, { ...bank, source: 'matched_import', matched_transaction_id: id }),
    transaction(id, date, amount, { ...bank, source: 'Matched', matched_transaction_id: bankId, entities_payee_id: 'payee-market' })];
};

// Some rows are out of order, so the reads must sort them.
const bootstrap = {
  first_month: '2026-11-01', last_month: '2026-12-01',
  be_budget: { id: planId, budget_id: 'budget-fixture', budget_name: 'Household', source: null, ...live,
    date_format: '{"format": "DD/MM/YYYY"}', currency_format: '{"iso_code": "CAD", "currency_symbol": "C$", "decimal_digits": 2}' },
  be_accounts: [
    { id: 'account-cash', account_name: 'Everyday', account_type: 'Checking', on_budget: true, is_closed: false, note: null, ...live },
    { id: 'account-old', account_name: 'Old Savings', account_type: 'Savings', on_budget: false, is_closed: true, note: 'moved', ...live },
    { id: 'account-gone', account_name: 'Deleted', account_type: 'Savings', on_budget: true, is_closed: false, note: null, is_tombstone: true }],
  be_account_calculations: [
    { id: 'ac/account-cash', entities_account_id: 'account-cash', cleared_balance: 123450, uncleared_balance: -3450, ...live }],
  be_master_categories: [
    { id: 'group-food', name: 'Food', is_hidden: null, ...live }, { id: 'group-hidden', name: 'Retired', is_hidden: true, ...live }],
  be_subcategories: [
    category('cat-groceries', 'Groceries', { goal_type: 'NEED', goal_target_amount: 400000 }),
    category('cat-fund', 'Rainy day', { goal_type: 'MF', monthly_funding: 50000 }),
    category('cat-hidden', 'Hidden', { is_hidden: true, entities_master_category_id: 'group-hidden' })],
  be_payees: [
    { id: 'payee-market', name: 'Corner Market', entities_account_id: null, ...live },
    { id: 'payee-transfer', name: 'Transfer : Old Savings', entities_account_id: 'account-old', ...live },
    { id: 'payee-gone', name: 'Deleted', entities_account_id: null, is_tombstone: true }],
  be_monthly_budgets: [monthRow('2026-11'), monthRow('2027-01'), monthRow('2026-12')],
  be_monthly_budget_calculations: [monthTotal('2026-11', { budgeted: 3000 }), monthTotal('2026-12',
    { immediate_income: 2000000, budgeted: 450000, cash_outflows: -30000, credit_outflows: -5000, available_to_budget: 1550000, age_of_money: 31 })],
  be_monthly_subcategory_budgets: [assigned('2026-12', 'cat-groceries', 400000), assigned('2026-12', 'cat-fund', 50000)],
  be_monthly_subcategory_budget_calculations: [
    spent('2026-12', 'cat-groceries', { cash_outflows: -30000, credit_outflows: -5000, balance: 365000, goal_percentage_complete: 100 }),
    spent('2026-12', 'cat-fund', { cash_outflows: 0, credit_outflows: 0, balance: 50000, goal_percentage_complete: null })],
  be_transactions: [
    ...matchedPair('tx-matched', 'tx-bank', '2026-12-02', -12500),
    transaction('tx-split', '2026-12-10', -35000, { memo: 'weekly', cleared: 'Cleared', flag: 'Blue', entities_payee_id: 'payee-market' }),
    transaction('tx-gone', '2026-12-09', -1000, { is_tombstone: true })],
  be_subtransactions: [
    splitLine('sub-1', 'tx-split', -30000, { entities_subcategory_id: 'cat-groceries' }),
    splitLine('sub-2', 'tx-split', -5000, { memo: 'snacks', entities_payee_id: 'payee-market', entities_subcategory_id: 'cat-fund' })],
  be_scheduled_transactions: [
    { id: 'sched-late', date: '2026-01-31', frequency: 'TwiceAYear', amount: -90000, memo: null, flag: null, entities_account_id: 'account-cash',
      entities_payee_id: 'payee-market', entities_subcategory_id: 'cat-fund', upcoming_instances: ['2027-01-31'], ...live },
    { id: 'sched-soon', date: '2026-12-20', frequency: 'Never', amount: 1500, memo: 'refund', flag: 'Red', entities_account_id: 'account-cash',
      entities_payee_id: null, entities_subcategory_id: null, upcoming_instances: [], ...live }]
};
const backfill = {
  first_month: '2026-11-01', last_month: '2026-12-01',
  be_monthly_budgets: [monthRow('2025-03')],
  be_monthly_budget_calculations: [monthTotal('2025-03', { immediate_income: 10000, available_to_budget: 10000 })],
  be_monthly_subcategory_budgets: [assigned('2025-03', 'cat-groceries', 7000)],
  be_monthly_subcategory_budget_calculations: [
    spent('2025-03', 'cat-groceries', { cash_outflows: -2000, credit_outflows: 0, balance: 5000, goal_percentage_complete: null })],
  be_transactions: [
    transaction('tx-old', '2025-03-04', -2000, { cleared: 'Reconciled', accepted: false, entities_payee_id: 'payee-transfer',
      transfer_account_id: 'account-old', entities_subcategory_id: 'cat-groceries', imported_payee: 'Bistro', original_imported_payee: 'BISTRO 42', imported_date: '2025-03-05',
      ynab_id: 'YNAB:-2000:2025-03-04:1', source: 'Imported' })],
  be_subtransactions: [splitLine('sub-old', 'tx-old', -2000, { transfer_account_id: 'account-old' })]
};

const syncType = request => JSON.parse(new URLSearchParams(request.body).get('request_data')).sync_type;
const answer = (entities, extra) => ({ json: { error: null, current_server_knowledge: 596, server_knowledge_of_device: 0,
  schema_version_of_server: 46, schema_version_of_response: 46, changed_entities: entities, ...extra } });

// change(entities, type) edits a copy of one answer before the page receives it.
function openPlan({ change = () => {}, session = `<meta name="session-token" content="${token}">`, constants = '{"YNAB_APP_VERSION":"26.1.2"}',
  path = `/${planId}/plan/202612`, ...options } = {}) {
  return createBoundReadPage({
    app: 'ynab', url: origin + path, secrets: [token],
    html: `${session}<script type="application/json" id="ynab_client_constants">${constants}</script>`,
    isolatedGlobals: { crypto: { randomUUID: () => deviceId }, Date: class extends Date { constructor() { super(2026, 11, 14, 12); } },
      ...options.isolatedGlobals },
    respond: options.respond || (request => {
      const type = syncType(request);
      const entities = clone(type === 'bootstrap' ? bootstrap : backfill);
      change(entities, type);
      return answer(entities);
    })
  });
}

const splitTransaction = { id: 'tx-split', date: '2026-12-10', amount: '-35.00', amount_milliunits: -35000, memo: 'weekly', cleared: 'cleared',
  approved: true, flag_color: 'blue', account_id: 'account-cash', account_name: 'Everyday', payee_id: 'payee-market', payee_name: 'Corner Market',
  category_id: '', category_name: '', transfer_account_id: '', imported_payee: '', original_imported_payee: '', imported_date: '', ynab_id: '',
  matched_transaction_id: '', source: '', deleted: false };
const oldTransaction = { id: 'tx-old', date: '2025-03-04', amount: '-2.00', amount_milliunits: -2000, memo: '', cleared: 'reconciled',
  approved: false, flag_color: '', account_id: 'account-cash', account_name: 'Everyday', payee_id: 'payee-transfer',
  payee_name: 'Transfer : Old Savings', category_id: 'cat-groceries', category_name: 'Groceries', transfer_account_id: 'account-old',
  imported_payee: 'Bistro', original_imported_payee: 'BISTRO 42', imported_date: '2025-03-05', ynab_id: 'YNAB:-2000:2025-03-04:1',
  matched_transaction_id: '', source: 'Imported', deleted: false };
const matchedTransaction = { id: 'tx-matched', date: '2026-12-02', amount: '-12.50', amount_milliunits: -12500, memo: '', cleared: 'cleared',
  approved: true, flag_color: '', account_id: 'account-cash', account_name: 'Everyday', payee_id: 'payee-market', payee_name: 'Corner Market',
  category_id: '', category_name: '', transfer_account_id: '', imported_payee: 'MARKET 1', original_imported_payee: 'MKT 0001',
  imported_date: '2026-12-02', ynab_id: 'YNAB:-12500:2026-12-02:1', matched_transaction_id: 'tx-bank', source: 'Matched', deleted: false };
const everyday = { id: 'account-cash', name: 'Everyday', type: 'Checking', on_budget: true, closed: false, balance: '120.00',
  balance_milliunits: 120000, cleared_balance: '123.45', uncleared_balance: '-3.45', note: '' };
const oldSavings = { id: 'account-old', name: 'Old Savings', type: 'Savings', on_budget: false, closed: true, balance: '0.00',
  balance_milliunits: 0, cleared_balance: '0.00', uncleared_balance: '0.00', note: 'moved' };
const december = { month: '2026-12-01', income: '2000.00', income_milliunits: 2000000, budgeted: '450.00', budgeted_milliunits: 450000,
  activity: '-35.00', activity_milliunits: -35000, to_be_budgeted: '1550.00', to_be_budgeted_milliunits: 1550000, age_of_money: 31 };
const november = { month: '2026-11-01', income: '0.00', income_milliunits: 0, budgeted: '3.00', budgeted_milliunits: 3000, activity: '0.00',
  activity_milliunits: 0, to_be_budgeted: '0.00', to_be_budgeted_milliunits: 0, age_of_money: null };
const march = { month: '2025-03-01', income: '10.00', income_milliunits: 10000, budgeted: '0.00', budgeted_milliunits: 0, activity: '0.00',
  activity_milliunits: 0, to_be_budgeted: '10.00', to_be_budgeted_milliunits: 10000, age_of_money: null };
const groceries = { id: 'cat-groceries', category_group_id: 'group-food', name: 'Groceries', hidden: false, budgeted: '400.00',
  budgeted_milliunits: 400000, activity: '-35.00', activity_milliunits: -35000, balance: '365.00', balance_milliunits: 365000,
  goal_type: 'NEED', goal_target: '400.00', goal_percentage_complete: 100 };
const fund = { id: 'cat-fund', category_group_id: 'group-food', name: 'Rainy day', hidden: false, budgeted: '50.00', budgeted_milliunits: 50000,
  activity: '0.00', activity_milliunits: 0, balance: '50.00', balance_milliunits: 50000, goal_type: 'MF', goal_target: '50.00',
  goal_percentage_complete: 0 };
const unused = { budgeted: '0.00', budgeted_milliunits: 0, activity: '0.00', activity_milliunits: 0, balance: '0.00', balance_milliunits: 0,
  goal_percentage_complete: 0 };
const hidden = { id: 'cat-hidden', category_group_id: 'group-hidden', name: 'Hidden', hidden: true, goal_type: '', goal_target: '0.00', ...unused };
const food = { id: 'group-food', name: 'Food', hidden: false };

const recent = ['bootstrap'];
const history = ['bootstrap', 'backfill'];
const reads = [
  ['get_plan', {}, recent, { plan: { id: planId, budget_id: 'budget-fixture', name: 'Household', date_format: 'DD/MM/YYYY',
    currency_symbol: 'C$', currency_iso_code: 'CAD' } }],
  ['list_accounts', {}, recent, { accounts: [everyday] }],
  ['get_account', { account_id: 'account-old' }, recent, { account: oldSavings }],
  ['list_categories', {}, recent, { groups: [food], categories: [groceries, fund] }],
  ['list_months', {}, history, { months: [december, november, march] }],
  ['get_month', { month: '2025-03-01' }, history, { month: march, categories: [
    { ...groceries, budgeted: '7.00', budgeted_milliunits: 7000, activity: '-2.00', activity_milliunits: -2000, balance: '5.00',
      balance_milliunits: 5000, goal_percentage_complete: 0 }, { ...fund, ...unused }] }],
  ['list_payees', {}, recent, { payees: [{ id: 'payee-market', name: 'Corner Market', transfer_account_id: '' },
    { id: 'payee-transfer', name: 'Transfer : Old Savings', transfer_account_id: 'account-old' }] }],
  ['list_transactions', {}, history, { transactions: [splitTransaction, matchedTransaction, oldTransaction] }],
  ['get_transaction', { transaction_id: 'tx-split' }, history, { transaction: splitTransaction, subtransactions: [
    { id: 'sub-1', transaction_id: 'tx-split', amount: '-30.00', amount_milliunits: -30000, memo: '', payee_id: '', payee_name: '',
      category_id: 'cat-groceries', category_name: 'Groceries', transfer_account_id: '', deleted: false },
    { id: 'sub-2', transaction_id: 'tx-split', amount: '-5.00', amount_milliunits: -5000, memo: 'snacks', payee_id: 'payee-market',
      payee_name: 'Corner Market', category_id: 'cat-fund', category_name: 'Rainy day', transfer_account_id: '', deleted: false }] }],
  ['get_transaction', { transaction_id: 'tx-old' }, history, { transaction: oldTransaction, subtransactions: [
    { id: 'sub-old', transaction_id: 'tx-old', amount: '-2.00', amount_milliunits: -2000, memo: '', payee_id: '', payee_name: '',
      category_id: '', category_name: '', transfer_account_id: 'account-old', deleted: false }] }],
  ['list_scheduled_transactions', {}, recent, { scheduled_transactions: [
    { id: 'sched-soon', date_first: '2026-12-20', date_next: '2026-12-20', frequency: 'never', amount: '1.50', amount_milliunits: 1500,
      memo: 'refund', flag_color: 'red', account_id: 'account-cash', account_name: 'Everyday', payee_id: '', payee_name: '', category_id: '',
      category_name: '', deleted: false },
    { id: 'sched-late', date_first: '2026-01-31', date_next: '2027-01-31', frequency: 'twiceAYear', amount: '-90.00', amount_milliunits: -90000,
      memo: '', flag_color: '', account_id: 'account-cash', account_name: 'Everyday', payee_id: 'payee-market', payee_name: 'Corner Market',
      category_id: 'cat-fund', category_name: 'Rainy day', deleted: false }] }]
];

for (const [action, args, steps, expected] of reads) {
  test(`ynab.${action} sends the web app's empty plan sync and returns the projection`, async () => {
    const { result, requests } = await openPlan().checkGuards('ynab.' + action, args);
    assert.deepEqual(result, { success: true, status: 200, data: expected, tier: 'T1b' });
    assert.deepEqual(requests.map(syncType), steps);
    for (const request of requests) {
      assert.deepEqual({ ...request, body: null }, { source: 'page', url: origin + '/api/v1/catalog', method: 'POST', body: null,
        credentials: 'include', mode: 'same-origin', redirect: 'manual', headers: {
          Accept: 'application/json, text/javascript, */*; q=0.01',
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'X-Requested-With': 'XMLHttpRequest',
          'X-Session-Token': token,
          'X-YNAB-Api-Version': '2026-01-01',
          'X-YNAB-Device-Id': deviceId,
          'X-YNAB-Device-OS': 'web',
          'X-YNAB-Device-App-Version': '26.1.2'
        } });
      const body = new URLSearchParams(request.body);
      assert.deepEqual([...body.keys()], ['operation_name', 'request_data']);
      assert.equal(body.get('operation_name'), 'syncBudgetData');
      // No knowledge interval and no changed entity means that nothing is uploaded.
      assert.deepEqual(JSON.parse(body.get('request_data')), { budget_version_id: planId, sync_type: syncType(request),
        starting_device_knowledge: 0, ending_device_knowledge: 0, device_knowledge_of_server: 0, calculated_entities_included: false,
        schema_version: 46, schema_version_of_knowledge: 46, changed_entities: {} });
    }
  });
}

test('YNAB filters keep closed accounts, hidden categories and transactions apart', async () => {
  const page = openPlan();
  const read = async (action, args) => (await page.invoke('ynab.' + action, args)).result.data;
  assert.deepEqual((await read('list_accounts', { include_closed: true })).accounts, [everyday, oldSavings]);
  const all = await read('list_categories', { include_hidden: true });
  assert.deepEqual(all, { groups: [food, { id: 'group-hidden', name: 'Retired', hidden: true }], categories: [groceries, fund, hidden] });
  assert.deepEqual((await read('get_month', { month: '2026-12', include_hidden: true })).categories, all.categories);
  for (const [args, ids] of [
    [{ account_id: 'account-cash' }, ['tx-split', 'tx-matched', 'tx-old']], [{ account_id: 'account-old' }, []],
    [{ since_date: '2026-12-10' }, ['tx-split']], [{ until_date: '2026-12-02' }, ['tx-matched', 'tx-old']],
    [{ payee_search: 'CORNER' }, ['tx-split', 'tx-matched']], [{ payee_search: 'market 1' }, ['tx-matched']],
    [{ payee_search: 'bistro 4' }, ['tx-old']], [{ payee_search: 'nowhere' }, []]
  ]) assert.deepEqual((await read('list_transactions', args)).transactions.map(item => item.id), ids, JSON.stringify(args));
  // The router sends a call with an empty argument to the T1a handler, where it still means "no filter".
  const { result } = await page.run('ynab.list_transactions', { account_id: '', since_date: '', payee_search: '' });
  assert.equal(result.data.transactions.length, 3);
});

test('YNAB lists the rows of its register and not the bank rows behind them', async () => {
  const shown = [null, 'Scheduler', 'Matched', 'Imported', 'ImportedPending', 'Pending'];
  const hiddenRows = ['raw_import', 'raw_pending', 'matched_import', 'matched_pending'];
  const page = openPlan({ change: (entities, type) => {
    entities.be_transactions = type === 'backfill' ? []
      : [...hiddenRows, ...shown].map(source => transaction('tx-' + source, '2026-12-01', -1000, { source }));
  } });
  const { data } = (await page.invoke('ynab.list_transactions')).result;
  assert.deepEqual(data.transactions.map(item => item.id), shown.map(source => 'tx-' + source));
  // matched_transaction_id names the bank row, so that row can still be read by ID.
  const bank = (await openPlan().invoke('ynab.get_transaction', { transaction_id: matchedTransaction.matched_transaction_id })).result;
  assert.deepEqual([bank.data.transaction.source, bank.data.transaction.matched_transaction_id], ['matched_import', 'tx-matched']);
});

test('YNAB accepts a plan larger than the default response limit', async () => {
  const page = openPlan({ change: entities => { entities.be_accounts[1].note = 'x'.repeat(5 * 1024 * 1024); } });
  assert.deepEqual((await page.invoke('ynab.list_accounts')).result.data, { accounts: [everyday] });
});

test('YNAB merges both answers by ID and reports a shortened list', async () => {
  const page = openPlan({ change: (entities, type) => {
    if (type === 'backfill') entities.be_transactions.push(transaction('tx-split', '2026-12-11', -36000));
    else {
      for (let i = 0; i < 100; i++) entities.be_transactions.push(transaction('tx-' + i, '2026-01-01', -1));
      for (let i = 0; i < 250; i++) entities.be_payees.push({ id: 'payee-' + i, name: 'Payee ' + i, entities_account_id: null, ...live });
    }
  } });
  const { data } = (await page.invoke('ynab.list_transactions')).result;
  assert.deepEqual([data.transactions.length, data.truncated, data.total], [100, true, 103]);
  assert.deepEqual([data.transactions[0].id, data.transactions[0].date], ['tx-split', '2026-12-11']);
  const { data: named } = (await page.invoke('ynab.list_payees')).result;
  assert.deepEqual([named.payees.length, named.truncated, named.total], [250, true, 252]);
});

test('YNAB sends nothing without a session, an open plan or valid arguments', async () => {
  const never = () => assert.fail('No request expected');
  for (const [options, code, reason] of [
    [{ session: '<meta name="session-token">', path: '/users/sign_in' }, 'RECIPE_LOGGED_OUT', 'ynab-signed-out'],
    [{ session: '<meta name="session-token" content="">' }, 'RECIPE_LOGGED_OUT', 'ynab-signed-out'],
    [{ session: '' }, 'RECIPE_DOM_FALLBACK_PENDING', 'ynab-session-tag-missing'],
    [{ path: '/' }, 'RECIPE_DOM_FALLBACK_PENDING', 'ynab-plan-not-open'],
    [{ path: '/settings/' + planId }, 'RECIPE_DOM_FALLBACK_PENDING', 'ynab-plan-not-open'],
    [{ path: `/${planId}0/plan` }, 'RECIPE_DOM_FALLBACK_PENDING', 'ynab-plan-not-open']
  ]) {
    const { result, requests } = await openPlan({ ...options, respond: never }).invoke('ynab.list_accounts');
    assert.deepEqual([result.code, result.reason, requests.length], [code, reason, 0], JSON.stringify(options));
  }
  const page = openPlan({ respond: never });
  for (const [action, args] of [
    ['get_account', { account_id: ' ' }], ['get_account', {}], ['get_transaction', { transaction_id: '' }],
    ['get_month', { month: '2026-13-01' }], ['get_month', { month: 'December 2026' }],
    ['list_transactions', { since_date: '12/01/2026' }], ['list_transactions', { until_date: '2026-12' }],
    ['list_accounts', { include_closed: 'yes' }], ['get_plan', { plan_id: planId }]
  ]) {
    for (const tier of ['T1a', 'T1b']) {
      const { result, requests } = await page.run('ynab.' + action, args, { tier });
      assert.deepEqual([result.success, result.code, requests.length], [false, 'RECIPE_SCHEMA_INVALID', 0], tier + JSON.stringify(args));
    }
  }
});

test('YNAB refuses an answer for another plan, schema or session', async () => {
  const cases = [
    [{ change: entities => { entities.be_budget.id = 'another-plan'; } }, 'ynab-plan-mismatch'],
    [{ change: entities => { delete entities.be_budget; } }, 'ynab-plan-mismatch'],
    [{ change: entities => { delete entities.be_payees; } }, 'ynab-sync-shape-mismatch'],
    [{ change: (entities, type) => { if (type === 'backfill') delete entities.be_transactions; } }, 'ynab-sync-shape-mismatch'],
    [{ respond: () => answer(bootstrap, { schema_version_of_response: 47 }) }, 'ynab-sync-shape-mismatch'],
    [{ respond: () => answer(bootstrap, { error: { id: 'user_does_not_have_read_permissions', message: 'No' } }) }, 'ynab-sync-shape-mismatch'],
    [{ respond: () => answer(null) }, 'ynab-sync-shape-mismatch'],
    [{ respond: () => ({ json: null }) }, 'ynab-sync-shape-mismatch'],
    [{ respond: () => ({ json: { error: { id: 'invalid_session_token', message: 'Unauthorized' } } }) }, 'ynab-session-expired', 'RECIPE_LOGGED_OUT']
  ];
  for (const [options, reason, code = 'RECIPE_DOM_FALLBACK_PENDING'] of cases) {
    const { result } = await openPlan(options).invoke('ynab.list_transactions');
    assert.deepEqual([result.success, result.code, result.reason, result.data], [false, code, reason, undefined], reason);
  }
  // Without the older rows the read fails with the status of that request.
  for (const [status, code] of [[401, 'RECIPE_LOGGED_OUT'], [503, 'RECIPE_HTTP_5XX']]) {
    const { result, requests } = await openPlan({ constants: '{}',
      respond: request => syncType(request) === 'bootstrap' ? answer(bootstrap) : { status } }).invoke('ynab.list_transactions');
    assert.deepEqual([result.success, result.code, result.status, result.data, requests.length], [false, code, status, undefined, 2]);
    assert.equal('X-YNAB-Device-App-Version' in requests[0].headers, false);
  }
  const outdated = await openPlan({ respond: () => ({ status: 426, json: { error: { id: 'client_app_update_required' } } }) })
    .invoke('ynab.list_accounts');
  assert.deepEqual([outdated.result.success, outdated.requests.length], [false, 1]);
});

test('YNAB refuses a plan switch during the read', async () => {
  const location = new URL(`${origin}/${planId}/plan`);
  const page = openPlan({ isolatedGlobals: { location }, respond: () => {
    location.pathname = '/ffffffff-1111-4222-8333-444455556666/plan';
    return answer(bootstrap);
  } });
  const { result } = await page.run('ynab.list_accounts');
  assert.deepEqual([result.code, result.data], ['RECIPE_ORIGIN_MISMATCH', undefined]);
});

test('YNAB reports a missing record instead of empty amounts', async () => {
  for (const [action, args, options] of [
    ['get_account', { account_id: 'account-gone' }], ['get_transaction', { transaction_id: 'tx-gone' }],
    ['get_month', { month: '2024-01-01' }], ['get_month', { month: '2027-01-01' }],
    ['list_categories', {}, { change: entities => { entities.be_monthly_budget_calculations = []; } }]
  ]) {
    const { result } = await openPlan(options).invoke('ynab.' + action, args);
    assert.deepEqual([result.success, result.reason], [false, 'ynab-record-not-found'], action);
  }
});
