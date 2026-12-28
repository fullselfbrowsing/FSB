(function (global) {
  'use strict';

  /**
   * YNAB same-origin internal API READ head.
   *
   * The signed-in app.ynab.com page holds a session token beside its cookies. Plan reads
   * run in the selected page and send the empty syncBudgetData request that the web app
   * sends when it loads a plan. The profile read obtains the token through a bounded
   * same-origin bootstrap request. Budget mutations remain guarded fail-closed until live
   * mutation-body UAT exists.
   */

  var ORIGIN = 'https://app.ynab.com';
  var SERVICE = 'app.ynab.com';
  var API_V2_BASE = ORIGIN + '/api/v2';
  // A plan with years of history is far larger than the default response limit.
  var MAX_PLAN_BYTES = 32 * 1024 * 1024;

  var STRING = { type: 'string' };
  var BOOLEAN = { type: 'boolean' };
  var NUMBER = { type: 'number' };
  var EMPTY_PARAMS = schema({}, []);
  var ACCOUNT_ID_PARAMS = schema({ account_id: STRING }, ['account_id']);
  var MONTH_PARAMS = schema({ month: STRING, include_hidden: BOOLEAN }, ['month']);
  var LIST_ACCOUNTS_PARAMS = schema({ include_closed: BOOLEAN }, []);
  var LIST_CATEGORIES_PARAMS = schema({ include_hidden: BOOLEAN }, []);
  var TRANSACTION_ID_PARAMS = schema({ transaction_id: STRING }, ['transaction_id']);
  var LIST_TRANSACTIONS_PARAMS = schema({
    account_id: STRING,
    since_date: STRING,
    until_date: STRING,
    payee_search: STRING
  }, []);

  var CREATE_CATEGORY_PARAMS = schema({ group_id: STRING, name: STRING, goal: { type: 'object' }, note: STRING }, ['group_id', 'name']);
  var CREATE_CATEGORY_GROUP_PARAMS = schema({ name: STRING }, ['name']);
  var CREATE_TRANSACTION_PARAMS = schema({
    account_id: STRING,
    date: STRING,
    amount: NUMBER,
    payee_name: STRING,
    payee_id: STRING,
    category_id: STRING,
    memo: STRING,
    cleared: { type: 'string', enum: ['cleared', 'uncleared', 'reconciled'] },
    approved: BOOLEAN,
    flag_color: { type: 'string', enum: ['red', 'orange', 'yellow', 'green', 'blue', 'purple'] }
  }, ['account_id', 'date', 'amount']);
  var DELETE_CATEGORY_PARAMS = schema({ category_id: STRING }, ['category_id']);
  var DELETE_CATEGORY_GROUP_PARAMS = schema({ group_id: STRING }, ['group_id']);
  var DELETE_TRANSACTION_PARAMS = schema({ transaction_id: STRING, account_id: STRING }, ['transaction_id', 'account_id']);
  var MOVE_CATEGORY_BUDGET_PARAMS = schema({
    month: STRING,
    amount: NUMBER,
    from_category_id: STRING,
    to_category_id: STRING
  }, ['month', 'amount']);
  var SNOOZE_CATEGORY_GOAL_PARAMS = schema({ category_id: STRING, month: STRING, snooze: BOOLEAN }, ['category_id', 'month']);
  var UPDATE_CATEGORY_PARAMS = schema({
    category_id: STRING,
    name: STRING,
    group_id: STRING,
    goal: { type: 'object' },
    hidden: BOOLEAN,
    note: STRING
  }, ['category_id']);
  var UPDATE_CATEGORY_BUDGET_PARAMS = schema({ category_id: STRING, month: STRING, budgeted: NUMBER }, ['category_id', 'month', 'budgeted']);
  var UPDATE_TRANSACTION_PARAMS = schema({
    transaction_id: STRING,
    account_id: STRING,
    date: STRING,
    amount: NUMBER,
    payee_name: STRING,
    payee_id: STRING,
    category_id: STRING,
    memo: STRING,
    cleared: { type: 'string', enum: ['cleared', 'uncleared', 'reconciled'] },
    approved: BOOLEAN,
    flag_color: { type: 'string', enum: ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'none'] }
  }, ['transaction_id', 'account_id']);

  function schema(properties, required) {
    var out = {
      type: 'object',
      properties: properties || {},
      additionalProperties: false
    };
    if (required && required.length) { out.required = required; }
    return out;
  }

  function typedRecipeError(code, extra) {
    var out = { success: false, code: code, errorCode: code, error: code };
    if (extra) {
      for (var k in extra) {
        if (Object.prototype.hasOwnProperty.call(extra, k)) { out[k] = extra[k]; }
      }
    }
    return out;
  }

  function fallback(slug, reason) {
    return typedRecipeError('RECIPE_DOM_FALLBACK_PENDING', {
      slug: slug,
      reason: reason || 'ynab-auth-or-shape-mismatch',
      fellBackToDom: true
    });
  }

  function isObject(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
  }

  function str(value) {
    return value === undefined || value === null ? '' : String(value);
  }

  function activeUrlFromContext(ctx) {
    var fields = ['url', 'currentUrl', 'pageUrl', 'activeUrl', 'tabUrl'];
    for (var i = 0; i < fields.length; i++) {
      var value = ctx && ctx[fields[i]];
      if (typeof value === 'string' && value) { return value; }
    }
    return '';
  }

  function bootstrapPath(ctx) {
    var activeUrl = activeUrlFromContext(ctx);
    try {
      var parsed = new URL(activeUrl || ORIGIN + '/');
      if (parsed.origin !== ORIGIN) { return '/'; }
      return (parsed.pathname || '/') + (parsed.search || '');
    } catch (e) {
      return '/';
    }
  }

  function deviceIdFor(ctx) {
    var n = Number(ctx && ctx.tabId);
    if (!Number.isFinite(n) || n < 0) { n = 1; }
    var suffix = String(Math.floor(n)).slice(-12).padStart(12, '0');
    return '00000000-0000-4000-8000-' + suffix;
  }

  function buildBootstrapSpec(ctx) {
    return {
      url: ORIGIN + bootstrapPath(ctx),
      method: 'GET',
      headers: { 'Accept': 'text/html,application/xhtml+xml,application/json' },
      body: null,
      query: {},
      authStrategy: 'same-origin-cookie',
      origin: ORIGIN,
      extract: '@'
    };
  }

  function attrValue(tag, attr) {
    var re = new RegExp(attr + "\\s*=\\s*([\"'])([\\s\\S]*?)\\1", 'i');
    var match = re.exec(String(tag || ''));
    return match && match[2] ? match[2] : '';
  }

  function sessionTokenFromText(text) {
    var tags = String(text || '').match(/<meta\b[^>]*>/gi) || [];
    for (var i = 0; i < tags.length; i++) {
      if (attrValue(tags[i], 'name') === 'session-token') {
        return attrValue(tags[i], 'content');
      }
    }
    return '';
  }

  function appVersionFromText(text) {
    var m = /YNAB_APP_VERSION["']?\s*[:=]\s*["']([^"']+)["']/.exec(String(text || ''));
    return m && m[1] ? m[1] : '';
  }

  function textFromResult(result) {
    if (!result) { return ''; }
    if (typeof result.text === 'string') { return result.text; }
    if (typeof result.body === 'string') { return result.body; }
    if (typeof result.data === 'string') { return result.data; }
    if (isObject(result.data)) {
      try { return JSON.stringify(result.data); } catch (e) { return ''; }
    }
    return '';
  }

  function resultFailed(result) {
    var status = Number(result && result.status || 0);
    return !result || result.success !== true || result.redirected || status === 401 || status === 403 || status >= 400;
  }

  async function bootstrapAuth(ctx, slug) {
    if (!ctx || typeof ctx.executeBoundSpec !== 'function') {
      return fallback(slug, 'ynab-execute-bound-spec-unavailable');
    }
    var boot = await ctx.executeBoundSpec(buildBootstrapSpec(ctx), ctx.tabId);
    if (resultFailed(boot)) { return fallback(slug, 'ynab-bootstrap-auth-failed'); }
    var text = textFromResult(boot);
    var sessionToken = sessionTokenFromText(text);
    if (!sessionToken) {
      return fallback(slug, 'ynab-bootstrap-auth-incomplete');
    }
    return {
      success: true,
      sessionToken: sessionToken,
      deviceId: deviceIdFor(ctx),
      appVersion: appVersionFromText(text)
    };
  }

  function headersFor(auth) {
    var headers = {
      'X-Session-Token': auth.sessionToken,
      'X-YNAB-Device-Id': auth.deviceId,
      'X-YNAB-Device-OS': 'web',
      'X-Requested-With': 'XMLHttpRequest',
      'Accept': 'application/json, text/javascript, */*; q=0.01'
    };
    if (auth.appVersion) { headers['X-YNAB-Device-App-Version'] = auth.appVersion; }
    return headers;
  }

  function apiGetSpec(endpoint, auth) {
    return {
      url: API_V2_BASE + endpoint,
      method: 'GET',
      headers: headersFor(auth),
      body: null,
      query: {},
      authStrategy: 'same-origin-cookie',
      origin: ORIGIN,
      extract: '@'
    };
  }

  function payloadFromResult(result, slug, reason) {
    if (resultFailed(result)) { return fallback(slug, reason + '-request-failed'); }
    var data = result.data;
    if (data === undefined && typeof result.text === 'string') {
      try { data = JSON.parse(result.text); } catch (e) { data = undefined; }
    }
    if (!isObject(data) || data.error || Array.isArray(data.errors)) {
      return fallback(slug, reason + '-shape-mismatch');
    }
    return data;
  }

  function withData(result, data) {
    var out = {};
    for (var key in result) {
      if (Object.prototype.hasOwnProperty.call(result, key)) { out[key] = result[key]; }
    }
    out.data = data;
    return out;
  }

  async function apiRead(slug, endpoint, mapper, ctx) {
    var auth = await bootstrapAuth(ctx, slug);
    if (!auth || auth.success !== true) { return auth; }
    var result = await ctx.executeBoundSpec(apiGetSpec(endpoint, auth), ctx.tabId);
    var data = payloadFromResult(result, slug, 'ynab-api');
    if (data && data.success === false) { return data; }
    try { return withData(result, mapper(data)); } catch (e) { return fallback(slug, 'ynab-api-map-failed'); }
  }

  function mapUser(u) {
    return {
      id: str(u && u.id),
      first_name: str(u && u.first_name),
      email: str(u && u.email)
    };
  }

  // Runs in the selected page and declares everything it uses, so the session token stays there.
  // YNAB loads a plan in two steps: "bootstrap" holds the plan, its lists and the recent months,
  // and "backfill" holds the older months and transactions.
  async function readPlanInPage(request) {
    // The plan schema that the web app requested in December 2026.
    var SCHEMA_VERSION = 46;
    var kit = globalThis.FsbPageKit.open(request);
    var args = kit.args;

    function selectedPlanId() {
      var match = /^\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?:\/|$)/.exec(location.pathname);
      return match ? match[1] : '';
    }

    var sessionTag = document.querySelector('meta[name="session-token"]');
    if (!sessionTag) { return kit.failure('ynab-session-tag-missing'); }
    // The tag has no content on a signed-out page.
    var sessionToken = sessionTag.getAttribute('content');
    if (!sessionToken) { return kit.failure('ynab-signed-out', 'RECIPE_LOGGED_OUT'); }
    var planId = selectedPlanId();
    if (!planId) { return kit.failure('ynab-plan-not-open'); }

    var headers = {
      'Accept': 'application/json, text/javascript, */*; q=0.01',
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'X-Requested-With': 'XMLHttpRequest',
      'X-Session-Token': sessionToken,
      'X-YNAB-Api-Version': '2026-01-01',
      // The web app also starts each plan load as a new device without prior knowledge.
      'X-YNAB-Device-Id': crypto.randomUUID(),
      'X-YNAB-Device-OS': 'web'
    };
    var appVersion = /YNAB_APP_VERSION["']?\s*[:=]\s*["']([^"']+)["']/.exec(kit.inlineScripts('YNAB_APP_VERSION').join('\n'));
    if (appVersion) { headers['X-YNAB-Device-App-Version'] = appVersion[1]; }

    async function sync(type) {
      var response = await kit.fetchJson('/api/v1/catalog', {
        method: 'POST', headers: headers, timeoutMs: 20000,
        body: 'operation_name=syncBudgetData&request_data=' + encodeURIComponent(JSON.stringify({
          budget_version_id: planId,
          sync_type: type,
          starting_device_knowledge: 0,
          ending_device_knowledge: 0,
          device_knowledge_of_server: 0,
          calculated_entities_included: false,
          schema_version: SCHEMA_VERSION,
          schema_version_of_knowledge: SCHEMA_VERSION,
          changed_entities: {}
        }))
      });
      if (!response.success) { return response; }
      var answer = response.data;
      if (answer?.error?.id === 'invalid_session_token') { return kit.failure('ynab-session-expired', 'RECIPE_LOGGED_OUT'); }
      // The web app also refuses an answer in another schema version.
      if (!kit.isObject(answer) || answer.error || answer.schema_version_of_response !== SCHEMA_VERSION
          || !kit.isObject(answer.changed_entities)) {
        return kit.failure('ynab-sync-shape-mismatch');
      }
      return { success: true, status: response.status, entities: answer.changed_entities };
    }

    var recent = await sync('bootstrap');
    if (!recent.success) { return recent; }
    var plan = recent.entities.be_budget;
    if (plan?.id !== planId) { return kit.failure('ynab-plan-mismatch'); }
    var older = null;
    if (request.history.length) {
      older = await sync('backfill');
      if (!older.success) { return older; }
    }
    if (selectedPlanId() !== planId) { return kit.failure('ynab-plan-changed', 'RECIPE_ORIGIN_MISMATCH'); }

    var rows = {};
    for (var name of request.current.concat(request.history)) {
      var parts = [recent.entities[name]];
      if (request.history.includes(name)) { parts.push(older.entities[name]); }
      if (!parts.every(Array.isArray)) { return kit.failure('ynab-sync-shape-mismatch'); }
      rows[name] = Array.from(new Map(parts.flat().map(function (row) { return [row.id, row]; })).values())
        .filter(function (row) { return row.is_tombstone !== true; });
    }

    function text(value) {
      return value === undefined || value === null ? '' : String(value);
    }

    function index(collection, key) {
      return new Map(rows[collection].map(function (row) { return [row[key], row]; }));
    }

    // YNAB counts in milliunits: 1000 is one unit of the plan's currency.
    function money(milliunits) {
      return ((milliunits || 0) / 1000).toFixed(2);
    }

    function amounts(values) {
      var out = {};
      Object.keys(values).forEach(function (key) {
        out[key] = money(values[key]);
        out[key + '_milliunits'] = values[key] || 0;
      });
      return out;
    }

    // Reports a shortened list instead of cutting it silently.
    function limited(key, items, limit) {
      var out = { [key]: items.slice(0, limit) };
      return items.length > limit ? Object.assign(out, { truncated: true, total: items.length }) : out;
    }

    function accounts() {
      var balances = index('be_account_calculations', 'entities_account_id');
      return rows.be_accounts.map(function (row) {
        var balance = balances.get(row.id) || {};
        return Object.assign(amounts({ balance: (balance.cleared_balance || 0) + (balance.uncleared_balance || 0) }), {
          id: text(row.id), name: text(row.account_name), type: text(row.account_type),
          on_budget: row.on_budget === true, closed: row.is_closed === true,
          cleared_balance: money(balance.cleared_balance), uncleared_balance: money(balance.uncleared_balance),
          note: text(row.note)
        });
      });
    }

    // YNAB also lists months it has not calculated yet. They have no amounts to report.
    function months() {
      var totals = index('be_monthly_budget_calculations', 'entities_monthly_budget_id');
      return rows.be_monthly_budgets.filter(function (row) { return totals.has(row.id); }).map(function (row) {
        var total = totals.get(row.id);
        return Object.assign(amounts({
          income: total.immediate_income,
          budgeted: total.budgeted,
          activity: (total.cash_outflows || 0) + (total.credit_outflows || 0),
          to_be_budgeted: total.available_to_budget
        }), { month: text(row.month), age_of_money: total.age_of_money ?? null });
      });
    }

    function findMonth(key) {
      return months().find(function (month) { return month.month.slice(0, 7) === key; });
    }

    function categories(monthKey) {
      var assigned = index('be_monthly_subcategory_budgets', 'id');
      var totals = index('be_monthly_subcategory_budget_calculations', 'entities_monthly_subcategory_budget_id');
      return rows.be_subcategories.filter(function (row) {
        return args.include_hidden || row.is_hidden !== true;
      }).map(function (row) {
        var id = 'mcb/' + monthKey + '/' + row.id;
        var total = totals.get(id) || {};
        return Object.assign(amounts({
          budgeted: assigned.get(id)?.budgeted,
          activity: (total.cash_outflows || 0) + (total.credit_outflows || 0),
          balance: total.balance
        }), {
          id: text(row.id), category_group_id: text(row.entities_master_category_id), name: text(row.name),
          hidden: row.is_hidden === true, goal_type: text(row.goal_type),
          goal_target: money(row.goal_type === 'MF' ? row.monthly_funding : row.goal_target_amount),
          goal_percentage_complete: total.goal_percentage_complete || 0
        });
      });
    }

    var indexes = {};
    function nameOf(collection, id) {
      indexes[collection] = indexes[collection] || index(collection, 'id');
      var row = indexes[collection].get(id);
      return text(row?.name ?? row?.account_name);
    }

    // The fields that a transaction, a split line and a scheduled transaction share.
    function entry(row) {
      return Object.assign(amounts({ amount: row.amount }), {
        id: text(row.id), memo: text(row.memo),
        payee_id: text(row.entities_payee_id), payee_name: nameOf('be_payees', row.entities_payee_id),
        category_id: text(row.entities_subcategory_id), category_name: nameOf('be_subcategories', row.entities_subcategory_id),
        deleted: false
      });
    }

    function accountEntry(row) {
      return Object.assign(entry(row), { flag_color: text(row.flag).toLowerCase(),
        account_id: text(row.entities_account_id), account_name: nameOf('be_accounts', row.entities_account_id) });
    }

    function transaction(row) {
      return Object.assign(accountEntry(row), {
        date: text(row.date), cleared: text(row.cleared).toLowerCase() || 'uncleared', approved: row.accepted === true,
        transfer_account_id: text(row.transfer_account_id), imported_payee: text(row.imported_payee),
        original_imported_payee: text(row.original_imported_payee), imported_date: text(row.imported_date),
        ynab_id: text(row.ynab_id), matched_transaction_id: text(row.matched_transaction_id), source: text(row.source)
      });
    }

    // YNAB keeps these bank rows out of its register. They still wait for import, or repeat a matched transaction.
    var HIDDEN_SOURCES = ['raw_import', 'raw_pending', 'matched_import', 'matched_pending'];

    var reads = {
      get_plan: function () {
        var currency = kit.parseJson(plan.currency_format);
        return { plan: {
          id: plan.id, budget_id: text(plan.budget_id), name: text(plan.budget_name),
          date_format: text(kit.parseJson(plan.date_format)?.format),
          currency_symbol: text(currency?.currency_symbol), currency_iso_code: text(currency?.iso_code)
        } };
      },
      list_accounts: function () {
        return { accounts: accounts().filter(function (account) { return args.include_closed || !account.closed; }) };
      },
      get_account: function () {
        var account = accounts().find(function (item) { return item.id === args.account_id; });
        return account && { account: account };
      },
      list_categories: function () {
        var now = new Date();
        var monthKey = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
        return findMonth(monthKey) && {
          groups: rows.be_master_categories.map(function (row) {
            return { id: text(row.id), name: text(row.name), hidden: row.is_hidden === true };
          }).filter(function (group) { return args.include_hidden || !group.hidden; }),
          categories: categories(monthKey)
        };
      },
      list_months: function () {
        return { months: months().sort(function (a, b) { return b.month.localeCompare(a.month); }) };
      },
      get_month: function () {
        var monthKey = args.month.slice(0, 7);
        var month = findMonth(monthKey);
        return month && { month: month, categories: categories(monthKey) };
      },
      list_payees: function () {
        return limited('payees', rows.be_payees.map(function (row) {
          return { id: text(row.id), name: text(row.name), transfer_account_id: text(row.entities_account_id) };
        }), 250);
      },
      list_transactions: function () {
        var needle = text(args.payee_search).toLowerCase();
        return limited('transactions', rows.be_transactions.map(transaction).filter(function (item) {
          return !HIDDEN_SOURCES.includes(item.source)
            && (!args.account_id || item.account_id === args.account_id)
            && (!args.since_date || item.date >= args.since_date)
            && (!args.until_date || item.date <= args.until_date)
            && [item.payee_name, item.imported_payee, item.original_imported_payee].some(function (payee) {
              return payee.toLowerCase().includes(needle);
            });
        }).sort(function (a, b) { return b.date.localeCompare(a.date); }), 100);
      },
      get_transaction: function () {
        var found = rows.be_transactions.find(function (row) { return row.id === args.transaction_id; });
        return found && {
          transaction: transaction(found),
          subtransactions: rows.be_subtransactions.filter(function (row) {
            return row.entities_transaction_id === args.transaction_id;
          }).map(function (row) {
            return Object.assign(entry(row), { transaction_id: text(row.entities_transaction_id),
              transfer_account_id: text(row.transfer_account_id) });
          })
        };
      },
      list_scheduled_transactions: function () {
        return { scheduled_transactions: rows.be_scheduled_transactions.map(function (row) {
          return Object.assign(accountEntry(row), {
            date_first: text(row.date), date_next: text(row.upcoming_instances?.[0] || row.date),
            // The sync answer capitalises the documented values: "EveryOtherWeek" is everyOtherWeek.
            frequency: text(row.frequency || 'never').replace(/^[A-Z]/, function (letter) { return letter.toLowerCase(); })
          });
        }).sort(function (a, b) { return a.date_next.localeCompare(b.date_next); }) };
      }
    };
    var data = reads[request.action]();
    return data ? { success: true, status: recent.status, data: data } : kit.failure('ynab-record-not-found');
  }

  function hasInvalidArguments(args, required) {
    return (required || []).some(function (name) { return !args[name].trim(); })
      || [args.since_date, args.until_date].some(function (date) { return !!date && !/^\d{4}-\d{2}-\d{2}$/.test(date); })
      || (args.month !== undefined && !/^\d{4}-(?:0[1-9]|1[0-2])(?:-\d{2})?$/.test(args.month));
  }

  // The collections that a read needs. The history names continue in the "backfill" answer.
  var ACCOUNTS = ['be_accounts', 'be_account_calculations'];
  var LINKS = ['be_accounts', 'be_payees', 'be_subcategories'];
  var MONTHS = ['be_monthly_budgets', 'be_monthly_budget_calculations'];
  var CATEGORY_AMOUNTS = ['be_monthly_subcategory_budgets', 'be_monthly_subcategory_budget_calculations'];

  function planRead(action, params, current, history) {
    return {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: 'read',
      params: params,
      boundRead: {
        requests: [{ method: 'POST', origin: ORIGIN, path: '/api/v1/catalog',
          purpose: 'Sends syncBudgetData with an empty change set, as the web app does when it loads a plan.' }],
        maxBytes: MAX_PLAN_BYTES,
        execute: function (args, ctx) {
          return hasInvalidArguments(args, params.required) ? ctx.failure('invalid-ynab-arguments', 'RECIPE_SCHEMA_INVALID')
            : ctx.runInPage(readPlanInPage, { action: action, args: args, current: current, history: history });
        }
      },
      handle: function (args, ctx) {
        return ctx.executeBoundPageRead({ origin: ctx.origin, namespace: 'ynab', action: action, args: args || {} }, ctx.tabId);
      }
    };
  }

  function readHandler(slug, params, mapper) {
    return {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: 'read',
      params: params,
      async handle(args, ctx) {
        return mapper(args || {}, ctx);
      }
    };
  }

  function guarded(slug, sideEffectClass, params, reason) {
    return {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: sideEffectClass,
      params: params,
      async handle() {
        return fallback(slug, reason);
      }
    };
  }

  var handlers = {
    'ynab.get_current_user': readHandler('ynab.get_current_user', EMPTY_PARAMS, function(_args, ctx) {
      return apiRead('ynab.get_current_user', '/user', function(data) { return { user: mapUser(data) }; }, ctx);
    }),
    'ynab.get_plan': planRead('get_plan', EMPTY_PARAMS, [], []),
    'ynab.list_accounts': planRead('list_accounts', LIST_ACCOUNTS_PARAMS, ACCOUNTS, []),
    'ynab.get_account': planRead('get_account', ACCOUNT_ID_PARAMS, ACCOUNTS, []),
    'ynab.list_categories': planRead('list_categories', LIST_CATEGORIES_PARAMS,
      ['be_master_categories', 'be_subcategories'].concat(MONTHS, CATEGORY_AMOUNTS), []),
    'ynab.list_months': planRead('list_months', EMPTY_PARAMS, [], MONTHS),
    'ynab.get_month': planRead('get_month', MONTH_PARAMS, ['be_subcategories'], MONTHS.concat(CATEGORY_AMOUNTS)),
    'ynab.list_payees': planRead('list_payees', EMPTY_PARAMS, ['be_payees'], []),
    'ynab.list_transactions': planRead('list_transactions', LIST_TRANSACTIONS_PARAMS, LINKS, ['be_transactions']),
    'ynab.get_transaction': planRead('get_transaction', TRANSACTION_ID_PARAMS, LINKS, ['be_transactions', 'be_subtransactions']),
    'ynab.list_scheduled_transactions': planRead('list_scheduled_transactions', EMPTY_PARAMS,
      LINKS.concat('be_scheduled_transactions'), []),

    'ynab.create_category': guarded('ynab.create_category', 'write', CREATE_CATEGORY_PARAMS, 'unverified-ynab-create-category-mutation'),
    'ynab.create_category_group': guarded('ynab.create_category_group', 'write', CREATE_CATEGORY_GROUP_PARAMS, 'unverified-ynab-create-category-group-mutation'),
    'ynab.create_transaction': guarded('ynab.create_transaction', 'write', CREATE_TRANSACTION_PARAMS, 'unverified-ynab-create-transaction-mutation'),
    'ynab.delete_category': guarded('ynab.delete_category', 'destructive', DELETE_CATEGORY_PARAMS, 'unverified-ynab-delete-category-mutation'),
    'ynab.delete_category_group': guarded('ynab.delete_category_group', 'destructive', DELETE_CATEGORY_GROUP_PARAMS, 'unverified-ynab-delete-category-group-mutation'),
    'ynab.delete_transaction': guarded('ynab.delete_transaction', 'destructive', DELETE_TRANSACTION_PARAMS, 'unverified-ynab-delete-transaction-mutation'),
    'ynab.move_category_budget': guarded('ynab.move_category_budget', 'write', MOVE_CATEGORY_BUDGET_PARAMS, 'unverified-ynab-move-category-budget-mutation'),
    'ynab.snooze_category_goal': guarded('ynab.snooze_category_goal', 'write', SNOOZE_CATEGORY_GOAL_PARAMS, 'unverified-ynab-snooze-category-goal-mutation'),
    'ynab.update_category': guarded('ynab.update_category', 'write', UPDATE_CATEGORY_PARAMS, 'unverified-ynab-update-category-mutation'),
    'ynab.update_category_budget': guarded('ynab.update_category_budget', 'write', UPDATE_CATEGORY_BUDGET_PARAMS, 'unverified-ynab-update-category-budget-mutation'),
    'ynab.update_transaction': guarded('ynab.update_transaction', 'write', UPDATE_TRANSACTION_PARAMS, 'unverified-ynab-update-transaction-mutation')
  };

  if (global.FsbCapabilityCatalog && typeof global.FsbCapabilityCatalog.registerHandler === 'function') {
    for (var slug in handlers) {
      if (Object.prototype.hasOwnProperty.call(handlers, slug)) {
        global.FsbCapabilityCatalog.registerHandler(slug, {
          tier: 'T1a',
          handler: handlers[slug],
          origin: ORIGIN,
          params: handlers[slug].params,
          descriptor: {
            slug: slug,
            service: SERVICE,
            sideEffectClass: handlers[slug].sideEffectClass,
            params: handlers[slug].params
          }
        });
      }
    }
  }

  global.FsbHandlerYnab = handlers;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
