'use strict';

/**
 * A coding agent's run and the tab it works in: whose tab the run may take,
 * the tab the user is shown, the name the page gives the agent, and the end of
 * the overlay with the run. That the bar moves with the run is in
 * tests/heads-up-controller.test.js.
 *
 * Run: node tests/delegation-tab-follow.test.js
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const DelegationTabSeed = require('../extension/utils/delegation-tab-seed.js');
const { readWorkerSource } = require('./helpers/worker-source.js');

const backgroundSource = readWorkerSource();

let passed = 0;
let failed = 0;
function check(condition, label) {
  if (condition) {
    passed += 1;
    console.log('  PASS: ' + label);
  } else {
    failed += 1;
    console.log('  FAIL: ' + label);
  }
}

function extractNamedFunction(source, name) {
  const asyncStart = source.indexOf('async function ' + name + '(');
  const start = asyncStart >= 0 ? asyncStart : source.indexOf('function ' + name + '(');
  if (start < 0) throw new Error('Function not found: ' + name);
  const brace = source.indexOf('{', start);
  let depth = 0;
  for (let index = brace; index < source.length; index++) {
    if (source[index] === '{') depth += 1;
    else if (source[index] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  throw new Error('Unbalanced function: ' + name);
}

// Like extractNamedFunction, but skips a destructured parameter list such as
// ({ params }) before brace-matching the body.
function extractFunctionBody(source, name) {
  const asyncStart = source.indexOf('async function ' + name + '(');
  const start = asyncStart >= 0 ? asyncStart : source.indexOf('function ' + name + '(');
  if (start < 0) throw new Error('Function not found: ' + name);
  let paren = 0;
  let bodyStart = -1;
  for (let index = source.indexOf('(', start); index < source.length; index++) {
    if (source[index] === '(') paren += 1;
    else if (source[index] === ')') { paren -= 1; if (paren === 0) { bodyStart = source.indexOf('{', index); break; } }
  }
  if (bodyStart < 0) throw new Error('Parameter list not found: ' + name);
  let depth = 0;
  for (let index = bodyStart; index < source.length; index++) {
    if (source[index] === '{') depth += 1;
    else if (source[index] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  throw new Error('Unbalanced function: ' + name);
}

(async function() {
  // -------------------------------------------------------------------------
  // 1. The tab the task was sent from.
  // -------------------------------------------------------------------------
  // The seed may hand a legacy surface tab to the newly registered
  // delegated agent, but it must never displace another real agent.
  console.log('\n--- delegated seed: live owners are never displaced ---');
  {
    DelegationTabSeed.clear();
    let releaseCalls = 0;
    let bindCalls = 0;
    const owner = 'agent_live_owner_0001';
    const reserved = DelegationTabSeed.reserve({
      delegationId: 'dlg_live_owner_0001',
      tabId: 11
    }, 1_000);
    const seeded = await DelegationTabSeed.adopt({
      delegationId: 'dlg_live_owner_0001',
      agentId: 'agent_codex_delegate_0001',
      registry: {
        getOwner: function() { return owner; },
        releaseTab: function() { releaseCalls += 1; },
        bindTab: function() { bindCalls += 1; }
      },
      tabsApi: {
        get: async function() {
          return { id: 11, incognito: false, url: 'https://example.com/' };
        }
      }
    }, 1_001);
    check(reserved === true && seeded === null,
      'a reserved tab already owned by a real agent is rejected');
    check(releaseCalls === 0 && bindCalls === 0,
      'live-owner rejection neither releases nor rebinds the tab');
    DelegationTabSeed.clear();
  }

  // -------------------------------------------------------------------------
  // 2. switch_tab foregrounds for a run the user started, even without active:true.
  // -------------------------------------------------------------------------
  console.log('\n--- switch_tab: a run the user started foregrounds its target ---');
  {
    const dispatcherSource = fs.readFileSync(path.resolve(__dirname, '../extension/ws/mcp-tool-dispatcher.js'), 'utf8');
    const switchSource = extractFunctionBody(dispatcherSource, 'handleSwitchTabRoute');
    const bindIdx = switchSource.indexOf("bindClaimedTabOrError({ tool: 'switch_tab'");
    const activateIdx = switchSource.indexOf('if (!forceForeground) await showUserStartedAgentTab(agentId, params.tabId);');
    check(bindIdx > 0 && activateIdx > bindIdx,
      'switch_tab shows the target for a run the user started, after the ownership bind');
    check(/_forceForeground\s*===\s*true\s*&&\s*params\.active\s*===\s*true/.test(switchSource),
      'explicit-foreground contract for ordinary clients is unchanged');
  }

  // -------------------------------------------------------------------------
  // 3. get_logs survives a service-worker restart: loadLogs merges, never replaces.
  // -------------------------------------------------------------------------
  console.log('\n--- automation logger: persisted tail merges on wake ---');
  {
    const loggerSource = fs.readFileSync(path.resolve(__dirname, '../extension/utils/automation-logger.js'), 'utf8');
    const stored = [
      { timestamp: '2026-08-22T07:45:52.000Z', level: 'info', message: 'User-started agent tab shown', data: { outcome: 'activated' } },
      { timestamp: '2026-08-22T07:45:53.000Z', level: 'info', message: 'Second line', data: { outcome: 'kept_after_grace' } }
    ];
    const writes = [];
    const context = vm.createContext({
      globalThis: null,
      console: { log() {}, warn() {}, error() {} },
      setTimeout, clearTimeout, setInterval, clearInterval, Date, Math, JSON, Promise, Set, Map, Array, Object, Number, String,
      chrome: {
        runtime: { id: 'ext' },
        storage: {
          local: {
            get: async function() { return { automationLogs: stored }; },
            set: async function(payload) { writes.push(payload); }
          }
        }
      }
    });
    context.globalThis = context;
    vm.runInContext(loggerSource, context);
    const logger = context.automationLogger;
    logger.logs = [{ timestamp: '2026-08-22T07:47:44.000Z', level: 'info', message: 'Init', data: {} }];
    await logger.loadLogs();
    check(logger.logs.length === 3 && logger.logs[0].message === 'User-started agent tab shown' && logger.logs[2].message === 'Init',
      'loadLogs prepends the persisted tail and keeps the fresh worker entries');
    await logger.loadLogs();
    check(logger.logs.length === 3, 'loadLogs is idempotent (no duplicates on a second merge)');
    check(backgroundSource.includes('Promise.resolve(automationLogger.loadLogs()).catch(() => {});'),
      'background restores the previous worker log tail on wake');
    check(/var AUTOMATION_LOGS_PERSISTED_TAIL = (\d+);/.test(loggerSource)
      && Number(loggerSource.match(/var AUTOMATION_LOGS_PERSISTED_TAIL = (\d+);/)[1]) >= 200,
      'persisted tail is large enough to hold a short run');
  }

  // -------------------------------------------------------------------------
  // 4. The bar can say "Claude" from the first render after register.
  // -------------------------------------------------------------------------
  console.log('\n--- register-time client label ---');
  {
    const dispatcherSource = fs.readFileSync(path.resolve(__dirname, '../extension/ws/mcp-tool-dispatcher.js'), 'utf8');
    const labelContext = vm.createContext({});
    vm.runInContext(extractNamedFunction(dispatcherSource, 'canonicalLabelFromClientInfo'), labelContext);
    check(vm.runInContext("canonicalLabelFromClientInfo({ name: 'claude-code', version: '1.0' })", labelContext) === 'Claude'
      && vm.runInContext("canonicalLabelFromClientInfo({ name: 'Codex CLI' })", labelContext) === 'Codex'
      && vm.runInContext("canonicalLabelFromClientInfo({ name: 'Cline' })", labelContext) === 'Cline'
      && vm.runInContext("canonicalLabelFromClientInfo({ name: '@cline/core' })", labelContext) === 'Cline'
      && vm.runInContext("canonicalLabelFromClientInfo({ name: 'Antigravity' })", labelContext) === 'Antigravity'
      && vm.runInContext("canonicalLabelFromClientInfo({ name: 'windsurf' })", labelContext) === null
      && vm.runInContext('canonicalLabelFromClientInfo(null)', labelContext) === null,
      'clientInfo names canonicalize to owner labels');
    const registerBody = extractFunctionBody(dispatcherSource, 'handleAgentRegisterRoute');
    check(registerBody.includes('canonicalLabelFromClientInfo(clientInfo)')
      && registerBody.includes('_persistAgentClientLabel(agentId, registerLabel)'),
      'agent:register persists the canonical label for the ownership label');
  }

  // -------------------------------------------------------------------------
  // 5. Terminal commit tears the on-page visual overlay down immediately:
  //     the controller invokes the injected releaseVisualSessions callback
  //     for the bound agent before the terminal emit, and background wires
  //     that callback to the lifecycle store's guarded per-agent clear.
  //     Without this, the overlay lingers until the 60s death alarm.
  // -------------------------------------------------------------------------
  console.log('\n--- terminal overlay teardown ---');
  {
    const controllerSource = fs.readFileSync(path.resolve(__dirname, '../extension/utils/delegation-controller.js'), 'utf8');
    const commitBody = extractFunctionBody(controllerSource, '_commitTerminal');
    const releaseIndex = commitBody.indexOf('releaseVisualSessions({ delegationId: record.delegationId, agentId: record.agentId })');
    const emitIndex = commitBody.indexOf('_emit(record, terminalEntry');
    check(releaseIndex > 0 && emitIndex > releaseIndex,
      '_commitTerminal releases visual sessions for the bound agent before the terminal emit');

    const wiringIndex = backgroundSource.indexOf('releaseVisualSessions: (');
    const wiringSlice = wiringIndex >= 0 ? backgroundSource.slice(wiringIndex, wiringIndex + 900) : '';
    check((backgroundSource.match(/releaseVisualSessions: \(/g) || []).length === 1
      && wiringSlice.includes("typeof MCPVisualSessionLifecycleUtils === 'undefined'")
      && wiringSlice.includes("MCPVisualSessionLifecycleUtils.clearVisualSessionsForAgent(agentId, { reason: 'delegation_terminal' })")
      && wiringSlice.includes('.catch(() => {})'),
      'background wires releaseVisualSessions to the guarded per-agent lifecycle clear');
  }

  console.log('\n' + passed + ' PASS / ' + failed + ' FAIL');
  if (failed > 0) process.exit(1);
})().catch(function(error) {
  console.error(error);
  process.exit(1);
});
