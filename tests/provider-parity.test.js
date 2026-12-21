'use strict';

/**
 * Phase 32 Plan 01 (v0.9.99 Native Capability Catalog -- Self-Healing Fallback) --
 * provider-parity unit suite (HEAL-05 / INV-03, D-13). Asserts the capability +
 * DOM-fallback DECISION is equivalent across ALL 7 universal-provider.js targets
 * (the existing PROVIDER_KEYS: xai/openai/anthropic/gemini/openrouter/lmstudio/
 * custom). The router sits BELOW the provider layer and never branches on provider,
 * so a stubbed broken result must yield the byte-identical typed reason regardless
 * of which provider's formatted tools are in play.
 *
 * WAVE 0 split (the correct Wave 0 state):
 *   - The FORMAT half (each provider formats the public tools without error; the two
 *     out-of-registry capability tools never appear) can pass TODAY -- INV-01 holds
 *     by construction (the autopilot's ai/loop-tools.js maps the registry plus the
 *     autopilot-only AUTOPILOT_VAULT_TOOLS, and adds the two capability tools
 *     only to its own list).
 *   - The FALLBACK-DECISION half depends on the Plan 03 router emit + Plan 04 wiring;
 *     it RED-s until the phase is complete. Both halves are kept so the suite reds
 *     until the milestone gate (HEAL-05) is fully green.
 *
 * Harness pieces reused VERBATIM from tests/tool-definitions-parity.test.js
 * (PROVIDER_KEYS :37, formatToolsForProvider + the tool-list requires
 * :120-122, formattedToolNames :75-84) and the router-invoke spy idiom from
 * tests/capability-autopilot-parity.test.js:127-137.
 *
 * Zero-framework FSB convention: module-level passed/failed counters,
 * check(cond,msg), process.exit(failed>0?1:0). ASCII-only, NO emojis.
 *
 * Run: node tests/provider-parity.test.js
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const REPO_ROOT = path.resolve(__dirname, '..');

// The 7 providers -- copied verbatim from tool-definitions-parity.test.js:37
// (confirmed against universal-provider.js PROVIDER_CONFIGS).
const PROVIDER_KEYS = ['xai', 'openai', 'anthropic', 'gemini', 'openrouter', 'lmstudio', 'custom'];
const SHIPPED_AGENT_IDS = ['claude-code', 'grok-build'];
const SECTION_ARGUMENT_INDEX = process.argv.indexOf('--section');
const SELECTED_SECTION = SECTION_ARGUMENT_INDEX === -1
  ? null
  : process.argv[SECTION_ARGUMENT_INDEX + 1];

if (SECTION_ARGUMENT_INDEX !== -1 && !SELECTED_SECTION) {
  throw new Error('--section requires a value');
}

// The two capability tools that MUST stay out-of-registry (INV-01) and therefore
// can never appear in any provider's formatted tool envelope.
const CAPABILITY_TOOL_NAMES = ['invoke_capability', 'search_capabilities'];

let passed = 0;
let failed = 0;

function check(cond, msg) {
  if (cond) {
    passed++;
    console.log('  PASS:', msg);
  } else {
    failed++;
    console.error('  FAIL:', msg);
  }
}

function sourceBetween(source, start, end) {
  const startIndex = source.indexOf(start);
  if (startIndex < 0) return '';
  const endIndex = source.indexOf(end, startIndex + start.length);
  return endIndex < 0 ? source.slice(startIndex) : source.slice(startIndex, endIndex);
}

// formattedToolNames -- copied verbatim from tool-definitions-parity.test.js:75-84.
// Handles the gemini functionDeclarations / anthropic flat / OpenAI function.name
// shape differences.
function formattedToolNames(formatted, provider) {
  if (provider === 'gemini') {
    return ((formatted[0] && formatted[0].functionDeclarations) || [])
      .map(function (decl) { return decl.name; });
  }
  if (provider === 'anthropic') {
    return formatted.map(function (tool) { return tool.name; });
  }
  return formatted.map(function (tool) { return tool.function && tool.function.name; });
}

const { formatToolsForProvider } = require(path.join(REPO_ROOT, 'extension', 'ai', 'tool-use-adapter.js'));
// The autopilot's tool list and prompt (ai/loop-tools.js, ai/loop-context.js)
// replaced getPublicTools and buildSystemPrompt in ai/agent-loop.js.
const loopTools = require(path.join(REPO_ROOT, 'extension', 'ai', 'loop-tools.js'));
const loopContext = require(path.join(REPO_ROOT, 'extension', 'ai', 'loop-context.js'));
const { EXECUTION_MODES } = require(path.join(REPO_ROOT, 'extension', 'ai', 'engine-config.js'));
const delegationPreflight = require(path.join(REPO_ROOT, 'extension', 'utils', 'delegation-preflight.js'));
const { Config } = require(path.join(REPO_ROOT, 'extension', 'config', 'config.js'));
const optionsSource = fs.readFileSync(path.join(REPO_ROOT, 'extension', 'ui', 'options.js'), 'utf8');
const barSource = fs.readFileSync(path.join(REPO_ROOT, 'extension', 'utils', 'heads-up-controller.js'), 'utf8');
const backgroundSource = fs.readFileSync(path.join(REPO_ROOT, 'extension', 'background.js'), 'utf8');

async function run() {
  // -------------------------------------------------------------------------
  // Accepted delegated runs bind provider, profile, auth, and billing into one
  // exact immutable identity across every shipped agent adapter.
  // -------------------------------------------------------------------------
  console.log('\n--- accepted identity foundation (MULTI-05) ---');

  const delegationProviders = require(path.join(
    REPO_ROOT,
    'extension',
    'utils',
    'delegation-providers.js',
  ));
  check(JSON.stringify(delegationProviders.AGENT_AUTH_STATES)
      === JSON.stringify(['chatgpt', 'api_key', 'oauth', 'unauthenticated', 'unknown'])
      && Object.isFrozen(delegationProviders.AGENT_AUTH_STATES),
    'auth states are the exact frozen five-value provider-neutral vocabulary');
  check(JSON.stringify(delegationProviders.AGENT_BILLING_KINDS)
      === JSON.stringify(['subscription', 'api', 'unknown'])
      && Object.isFrozen(delegationProviders.AGENT_BILLING_KINDS),
    'billing kinds are the exact frozen three-value provider-neutral vocabulary');

  const publicMetadataBefore = JSON.stringify([
    { id: 'claude-code', label: 'Claude Code', billingKind: 'subscription' },
    { id: 'grok-build', label: 'Grok Build', billingKind: 'subscription' },
  ]);
  check(JSON.stringify(delegationProviders.list()) === publicMetadataBefore
      && JSON.stringify(delegationProviders.get('claude-code'))
        === JSON.stringify({ id: 'claude-code', label: 'Claude Code', billingKind: 'subscription' })
      && JSON.stringify(delegationProviders.get('opencode'))
        === JSON.stringify({ id: 'opencode', label: 'OpenCode', billingKind: 'unknown' })
      && JSON.stringify(delegationProviders.get('codex'))
        === JSON.stringify({ id: 'codex', label: 'Codex', billingKind: 'unknown' })
      && JSON.stringify(delegationProviders.get('grok-build'))
        === JSON.stringify({ id: 'grok-build', label: 'Grok Build', billingKind: 'subscription' }),
    'active metadata uses one exact shape while retired providers remain known for history');
  check(delegationProviders.resolveAgentBillingKind('claude-code', 'unknown') === 'subscription'
      && delegationProviders.resolveAgentBillingKind('opencode', 'unknown') === 'unknown'
      && delegationProviders.resolveAgentBillingKind('codex', 'chatgpt') === 'subscription'
      && delegationProviders.resolveAgentBillingKind('codex', 'api_key') === 'api'
      && delegationProviders.resolveAgentBillingKind('grok-build', 'oauth') === 'subscription',
    'each shipped provider retains its closed accepted auth-to-billing behavior');
  for (const [providerId, authState] of [
    ['claude-code', 'chatgpt'],
    ['claude-code', 'api_key'],
    ['opencode', 'unauthenticated'],
    ['opencode', '__proto__'],
    ['codex', 'unknown'],
    ['codex', 'unauthenticated'],
    ['grok-build', 'api_key'],
    ['constructor', 'unknown'],
  ]) {
    check(delegationProviders.resolveAgentBillingKind(providerId, authState) === null,
      `${providerId}/${authState}: invalid or unshipped auth-to-billing pair fails closed`);
  }

  const acceptedIdentity = {
    providerId: 'opencode',
    label: 'OpenCode',
    profileVersion: '1.14.25',
    authState: 'unknown',
    billingKind: 'unknown',
  };
  const validatedIdentity = delegationProviders.validateAcceptedAgentIdentity(acceptedIdentity);
  acceptedIdentity.providerId = 'claude-code';
  acceptedIdentity.label = 'Claude Code';
  acceptedIdentity.profileVersion = 'mutated-after-validation';
  check(validatedIdentity
      && JSON.stringify(validatedIdentity) === JSON.stringify({
        providerId: 'opencode',
        label: 'OpenCode',
        profileVersion: '1.14.25',
        authState: 'unknown',
        billingKind: 'unknown',
      })
      && Object.isFrozen(validatedIdentity),
    'validator returns one immutable canonical copy unaffected by caller mutation');

  const nullPrototypeIdentity = Object.assign(Object.create(null), {
    providerId: 'claude-code',
    label: 'Claude Code',
    profileVersion: '2.1.177',
    authState: 'unknown',
    billingKind: 'subscription',
  });
  check(JSON.stringify(delegationProviders.validateAcceptedAgentIdentity(nullPrototypeIdentity))
      === JSON.stringify({
        providerId: 'claude-code',
        label: 'Claude Code',
        profileVersion: '2.1.177',
        authState: 'unknown',
        billingKind: 'subscription',
      }),
    'validator accepts an exact null-prototype own-data record');

  let accessorReads = 0;
  const accessorIdentity = {
    providerId: 'opencode',
    label: 'OpenCode',
    profileVersion: '1.14.25',
    authState: 'unknown',
  };
  Object.defineProperty(accessorIdentity, 'billingKind', {
    enumerable: true,
    get() {
      accessorReads += 1;
      return 'unknown';
    },
  });
  const symbolIdentity = { ...nullPrototypeIdentity };
  symbolIdentity[Symbol('extra')] = true;
  const inheritedIdentity = Object.assign(Object.create({ inherited: true }), nullPrototypeIdentity);
  const hostileIdentities = [
    null,
    [],
    { ...nullPrototypeIdentity, extra: true },
    Object.fromEntries(Object.entries(nullPrototypeIdentity).filter(([key]) => key !== 'authState')),
    { ...nullPrototypeIdentity, providerId: 'codex', label: 'Codex' },
    { ...nullPrototypeIdentity, label: 'Open Code' },
    { ...nullPrototypeIdentity, profileVersion: null },
    { ...nullPrototypeIdentity, profileVersion: '' },
    { ...nullPrototypeIdentity, authState: 'chatgpt' },
    { ...nullPrototypeIdentity, billingKind: 'api' },
    accessorIdentity,
    symbolIdentity,
    inheritedIdentity,
  ];
  hostileIdentities.forEach((identity, index) => {
    check(delegationProviders.validateAcceptedAgentIdentity(identity) === null,
      `hostile accepted-identity shape ${index + 1} fails closed`);
  });
  check(accessorReads === 0, 'accepted-identity validation never invokes caller accessors');
  check(JSON.stringify(delegationProviders.ids())
      === JSON.stringify(['claude-code', 'grok-build'])
      && delegationProviders.isShippedId('codex') === false
      && delegationProviders.isKnownId('codex') === true
      && delegationProviders.isShippedId('opencode') === false
      && delegationProviders.isKnownId('opencode') === true,
    'the active roster excludes retired providers while retaining historical metadata');

  if (SELECTED_SECTION === 'accepted-identity-foundation') {
    console.log('\nprovider-parity: ' + passed + ' passed, ' + failed + ' failed');
    process.exit(failed > 0 ? 1 : 0);
  }
  if (SELECTED_SECTION === 'delegated-agent-parity') {
    const identityMatrix = [
      ['claude-code', 'unknown', '2.1.177', 'subscription'],
      ['grok-build', 'oauth', 'grok-acp-v1', 'subscription'],
    ];
    identityMatrix.forEach(([providerId, authState, profileVersion, billingKind]) => {
      const identity = delegationProviders.createAcceptedAgentIdentity(providerId, authState);
      check(identity
          && identity.providerId === providerId
          && identity.profileVersion === profileVersion
          && identity.authState === authState
          && identity.billingKind === billingKind
          && Object.isFrozen(identity),
      `${providerId}/${authState}: canonical accepted identity is exact and immutable`);
    });
    const historicalCodexIdentity = delegationProviders.validateAcceptedAgentIdentity({
      providerId: 'codex',
      label: 'Codex',
      profileVersion: '0.142.5',
      authState: 'chatgpt',
      billingKind: 'subscription',
    });
    check(historicalCodexIdentity !== null
        && delegationProviders.createAcceptedAgentIdentity('codex', 'chatgpt') === null,
      'retired Codex identities remain readable but cannot be created for a new run');
    const historicalOpenCodeIdentity = delegationProviders.validateAcceptedAgentIdentity({
      providerId: 'opencode',
      label: 'OpenCode',
      profileVersion: '1.14.25',
      authState: 'unknown',
      billingKind: 'unknown',
    });
    check(historicalOpenCodeIdentity !== null
        && delegationProviders.createAcceptedAgentIdentity('opencode', 'unknown') === null,
      'retired OpenCode identities remain readable but cannot be created for a new run');
    check(delegationProviders.list().every((metadata) => (
      JSON.stringify(Object.keys(metadata)) === JSON.stringify(['id', 'label', 'billingKind'])
    )), 'every agent exposes the same provider-neutral public metadata shape');

    const feedSource = fs.readFileSync(
      path.join(REPO_ROOT, 'extension', 'ui', 'delegation-feed.js'),
      'utf8',
    );
    check(feedSource.includes("'acceptedIdentity', 'activeTab'")
        && feedSource.includes('validateAcceptedAgentIdentity')
        && feedSource.includes('renderSummary(snapshot.summary, snapshot.acceptedIdentity)'),
      'shared feed validates and renders only the persisted accepted identity');
    check(!/_definition\(initList,\s*['"]Profile['"]/.test(feedSource),
      'shared init presentation has no visible Profile definition');
    check(!/providerId\s*={2,3}\s*['"]codex['"]|delegation-(?:entry|summary)-codex/i.test(feedSource),
      'Codex adds no provider-specific feed branch, class, or renderer');

    console.log('\nprovider-parity: ' + passed + ' passed, ' + failed + ' failed');
    process.exit(failed > 0 ? 1 : 0);
  }
  if (SELECTED_SECTION !== null) {
    throw new Error('unknown section: ' + SELECTED_SECTION);
  }

  // -------------------------------------------------------------------------
  // (0) Phase 61 provider namespace parity. The seven BYOK ids remain the only
  // API surface, while each shipped agent provider requires its exact
  // authoritative kind/id pair. A latent agent choice under API kind is inert.
  // -------------------------------------------------------------------------
  console.log('\n--- (0) API and delegated provider namespaces remain disjoint (INV-03 / UX-01) ---');

  check(JSON.stringify(PROVIDER_KEYS) === JSON.stringify([
    'xai', 'openai', 'anthropic', 'gemini', 'openrouter', 'lmstudio', 'custom'
  ]), 'the universal provider matrix remains exactly the existing seven API ids');
  const defaults = new Config().defaults;
  check(defaults.providerKind === 'api' && defaults.agentProviderId === '',
    'background config keeps API kind and the canonical empty agent id as defaults');
  check(/providerKind:\s*'api'/.test(optionsSource) && /agentProviderId:\s*''/.test(optionsSource),
    'options keeps its canonical API/empty-agent default storage shape');

  const modeNames = Object.keys(EXECUTION_MODES);
  check(JSON.stringify(modeNames) === JSON.stringify([
    'autopilot', 'mcp-manual', 'mcp-agent', 'dashboard-remote', 'delegated'
  ]), 'delegated is exactly the fifth execution mode without renaming the four established modes');
  check(EXECUTION_MODES.delegated.name === 'delegated'
      && JSON.stringify(Object.keys(EXECUTION_MODES.delegated.safetyLimits))
        === JSON.stringify(['wallClockMs', 'eventSilenceMs'])
      && EXECUTION_MODES.delegated.safetyLimits.wallClockMs === 2700000
      && EXECUTION_MODES.delegated.safetyLimits.eventSilenceMs === 120000,
    'the fifth mode has its separate lifecycle namespace and no legacy iteration/cost cap');
  check(PROVIDER_KEYS.every((provider) => !modeNames.includes(provider))
      && !PROVIDER_KEYS.includes('delegated')
      && !PROVIDER_KEYS.includes('claude-code'),
    'execution modes, API providers, and executable agent ids remain disjoint namespaces');

  for (const modelProvider of PROVIDER_KEYS) {
    for (const storedAgentId of ['', ...SHIPPED_AGENT_IDS, 'codex', 'opencode']) {
      const apiInput = {
        providerKind: 'api',
        agentProviderId: storedAgentId,
        modelProvider,
        bridgeState: {
          status: 'connected', connected: true, pairingStatus: 'paired',
          delegationConnection: { state: 'connected' }
        }
      };
      const apiResult = delegationPreflight.check(apiInput);
      check(apiResult.ok === true
          && apiResult.kind === 'api'
          && apiResult.providerId === modelProvider
          && apiResult.agentProviderId === '',
      modelProvider + ': API routing preserves ' + (storedAgentId || 'empty-string')
        + ' storage compatibility without write-back');
    }
  }

  for (const candidate of [
    'claude-code', 'Claude-Code', 'CLAUDE-CODE', 'opencode', 'codex', 'grok-build',
    'xai', 'anthropic', '', '__proto__', 'constructor'
  ]) {
    const acceptedIdentity = delegationProviders.createAcceptedAgentIdentity(
      candidate,
      candidate === 'codex' ? 'chatgpt' : (candidate === 'grok-build' ? 'oauth' : 'unknown'),
    );
    const result = delegationPreflight.check({
      providerKind: 'agent',
      agentProviderId: candidate,
      modelProvider: 'xai',
      bridgeState: {
        status: 'connected', connected: true, pairingStatus: 'paired',
        delegationConnection: { state: 'connected' }
      },
      compatibility: {
        status: 'supported',
        reason: candidate === 'grok-build' ? 'capability_verified' : 'within_tested_range',
        checkedAt: 100
      },
      acceptedIdentity,
    });
    const isShippedAgent = SHIPPED_AGENT_IDS.includes(candidate);
    check(result.ok === isShippedAgent
        && (isShippedAgent
          ? result.kind === 'agent' && result.providerId === candidate
          : result.code === 'unsupported_provider'),
    (candidate || 'empty') + ': only an exact shipped agent provider pair is executable');
  }

  // A task from the bar on the page (utils/heads-up-controller.js): the same
  // check decides whether it runs here or goes to a coding agent.
  const barStart = sourceBetween(barSource, 'async function start(tabId, task) {', "// ---- a task handed to a coding agent");
  const barHandOff = sourceBetween(barSource, 'async function handOff(', 'async function beginAgent(');
  const agentAt = barStart.indexOf("checked.kind === 'agent') return handOff(");
  const refusedAt = barStart.indexOf("checked.kind !== 'api') {");
  const runAt = barStart.indexOf("action: 'startAutomation'");
  check(agentAt !== -1 && agentAt < refusedAt && refusedAt < runAt,
    'the bar starts a run only for an API provider, after the agent and refused cases');
  check(/append\(conversationId, 'user', text\)/.test(barStart)
      && !/FSB_DELEGATION_(?:CONSENT|START)/.test(barStart)
      && !/startAutomation/.test(barHandOff),
    'a run in this browser and a task handed to a coding agent stay separate');

  const backgroundStart = sourceBetween(
    backgroundSource,
    'async function handleStartAutomation(request, sender, sendResponse) {',
    'async function handleStopAutomation',
  );
  const agentBranch = sourceBetween(
    backgroundStart,
    "if (authoritativeProvider.providerKind === 'agent') {",
    '// Get the target tab ID',
  );
  check(agentBranch.includes('fsbDelegationConsentCommand')
      && !/agentProviderId|modelProvider/.test(agentBranch)
      && backgroundStart.indexOf("providerKind === 'agent'")
        < backgroundStart.indexOf('// Get the target tab ID'),
    'background diverts only authoritative agent kind while API start ordering remains intact');

  // -------------------------------------------------------------------------
  // (a) FORMAT half (INV-01) -- the capability surface is provider-independent.
  // For each of the 7 providers the public tools format without error and NEITHER
  // capability tool appears in the formatted envelope (they are out-of-registry;
  // getPublicTools maps the registry plus AUTOPILOT_VAULT_TOOLS). This half can
  // pass TODAY.
  // -------------------------------------------------------------------------
  console.log('\n--- (a) capability surface is provider-independent: 7 providers format + capability tools absent (INV-01) ---');

  // The registry tools the autopilot declares, without the two capability
  // tools it adds on its own (the autopilot harness decision record: they are
  // declared to the model but stay out of the shared registry and MCP).
  const publicTools = loopTools.project({ capabilities: false });
  check(Array.isArray(publicTools) && publicTools.length > 0,
    'the autopilot declares a non-empty registry tool list');
  const declared = loopTools.project({ capabilities: true }).map(function (tool) { return tool.name; });
  check(CAPABILITY_TOOL_NAMES.every(function (name) { return declared.indexOf(name) !== -1; }),
    'the autopilot declares search_capabilities and invoke_capability itself');

  const systemPrompt = loopContext.systemPrompt({ capabilities: true });
  check(systemPrompt.indexOf('search_capabilities') !== -1,
    'the autopilot prompt explains search_capabilities');
  check(systemPrompt.indexOf('invoke_capability') !== -1,
    'the autopilot prompt explains invoke_capability');
  check(systemPrompt.indexOf('RECIPE_DOM_FALLBACK_PENDING') !== -1
      && systemPrompt.indexOf('RECIPE_EXPIRED') !== -1,
    'the autopilot prompt preserves capability rot fallback reasons for DOM recovery');

  PROVIDER_KEYS.forEach(function (provider) {
    let formatted = null;
    let threw = null;
    try {
      formatted = formatToolsForProvider(publicTools, provider);
    } catch (err) {
      threw = err;
    }
    check(!threw && formatted,
      provider + ': formatToolsForProvider(publicTools) succeeds without error');
    const names = threw ? [] : formattedToolNames(formatted, provider);
    CAPABILITY_TOOL_NAMES.forEach(function (capName) {
      check(names.indexOf(capName) === -1,
        provider + ': ' + capName + ' is ABSENT from the formatted tool envelope (out-of-registry, INV-01)');
    });
  });

  // -------------------------------------------------------------------------
  // (b) FALLBACK-DECISION half (HEAL-05 / INV-03) -- the typed reason a broken
  // recipe yields is byte-equal across all 7 providers. This drives the REAL
  // capability-router.invoke (NOT a canned spy -- a spy would pre-bake the answer
  // and make the suite self-fulfilling), feeding it a synthetic BROKEN
  // executeBoundSpec result (an HTTP 404) via a stubbed fetch primitive + catalog.
  // The router sits BELOW the provider layer and never branches on provider, so the
  // typed reason MUST be byte-identical regardless of which provider's formatted
  // tools are in play.
  //
  // RED TODAY (the correct Wave 0 state): the real router has NO post-executeBoundSpec
  // classify hook yet (Plan 03 adds classifyRecipeBroken in _runDeclarativeTier), so a
  // broken 404 passes straight through as { success:true, status:404, tier:'T1b' } --
  // NOT the dual-field RECIPE_DOM_FALLBACK_PENDING the assertion demands. The half
  // turns GREEN once Plan 03 emits the typed reason on a broken verdict (HEAL-01),
  // and the milestone gate (HEAL-05) closes when the full chain is green.
  // -------------------------------------------------------------------------
  console.log('\n--- (b) the fallback decision (typed reason) is equivalent across all 7 providers (HEAL-05 / INV-03) ---');

  const SLUG = 'github.notifications';
  const BROKEN_CODE = 'RECIPE_DOM_FALLBACK_PENDING';

  // Load the REAL router + its collaborators the way capability-router.test.js does
  // (the same cfworker/jmespath/interpreter preload). The router reads the catalog +
  // fetch primitive off globalThis, which we stub per-provider below.
  vm.runInThisContext(fs.readFileSync(path.join(REPO_ROOT, 'extension', 'lib', 'cfworker-json-schema.min.js'), 'utf8'));
  globalThis.jmespath = require(path.join(REPO_ROOT, 'extension', 'lib', 'jmespath.min.js'));
  require(path.join(REPO_ROOT, 'extension', 'utils', 'capability-recipe-schema.js'));
  require(path.join(REPO_ROOT, 'extension', 'utils', 'capability-auth-strategies.js'));
  globalThis.FsbCapabilityInterpreter = require(path.join(REPO_ROOT, 'extension', 'utils', 'capability-interpreter.js'));

  let ROUTER = null;
  try {
    ROUTER = require(path.join(REPO_ROOT, 'extension', 'utils', 'capability-router.js'));
  } catch (err) {
    console.error('  (router require threw -- acceptable Wave 0 RED):', err && err.message ? err.message : err);
  }

  const priorCatalog = globalThis.FsbCapabilityCatalog;
  const priorFetch = globalThis.FsbCapabilityFetch;

  // A T1b recipe whose bound fetch returns a BROKEN 404 (the recipe-broken verdict
  // Plan 03 classifies). The recipe carries expectedShape so the classifier has the
  // structural signal too.
  const BROKEN_RECIPE = {
    schemaVersion: 1,
    id: SLUG,
    origin: 'https://github.com',
    endpoint: '/notifications',
    method: 'GET',
    authStrategy: 'same-origin-cookie',
    extract: '@'
  };
  globalThis.FsbCapabilityCatalog = {
    resolve(slug) {
      return slug === SLUG ? { tier: 'T1b', recipe: BROKEN_RECIPE } : null;
    }
  };
  globalThis.FsbCapabilityFetch = {
    async executeBoundSpec() {
      // A normalized executeBoundSpec success-shape carrying a 404 -> recipe-broken.
      return { success: true, status: 404, finalUrl: 'https://github.com/notifications', redirected: false, data: null, text: 'not found' };
    }
  };

  // Drive the REAL router once PER provider. The provider's formatted tools are the
  // "context"; the router result must be provider-independent. We assert the router
  // emits the typed RECIPE_DOM_FALLBACK_PENDING reason on the broken fetch.
  const reasonsByProvider = {};
  for (const provider of PROVIDER_KEYS) {
    // Format this provider's tools (proves the provider context is exercised) -- the
    // formatting must not alter the downstream fallback decision.
    try { formatToolsForProvider(publicTools, provider); } catch (_e) { /* RED-tracked above */ }

    let surfacedReason = null;
    if (ROUTER && typeof ROUTER.invoke === 'function') {
      try {
        const res = await ROUTER.invoke(SLUG, {}, { origin: 'https://github.com', tabId: 11 });
        if (res && typeof res.code === 'string') {
          surfacedReason = res.code;
        }
      } catch (err) {
        console.error('  (router.invoke threw for ' + provider + ' -- acceptable Wave 0 RED):',
          err && err.message ? err.message : err);
      }
    }
    reasonsByProvider[provider] = surfacedReason;
    check(surfacedReason === BROKEN_CODE,
      provider + ': the REAL router emits the typed reason ' + BROKEN_CODE
        + ' on a broken 404 fetch (RED until Plan 03 adds the classify hook)');
  }

  // The decisive INV-03 assertion: every provider yielded the SAME typed reason
  // (byte-equal). The router never branches on provider, so the reason is identical.
  const distinct = Array.from(new Set(PROVIDER_KEYS.map(function (p) { return String(reasonsByProvider[p]); })));
  check(distinct.length === 1,
    'INV-03: the typed fallback reason is BYTE-EQUAL across all 7 providers (the router never branches on provider) -- got '
      + JSON.stringify(distinct));
  check(distinct.length === 1 && distinct[0] === BROKEN_CODE,
    'HEAL-05: the single provider-independent fallback reason is ' + BROKEN_CODE
      + ' (RED until Plan 03 emits it on a broken verdict)');

  // Restore globals.
  if (priorCatalog === undefined) { delete globalThis.FsbCapabilityCatalog; } else { globalThis.FsbCapabilityCatalog = priorCatalog; }
  if (priorFetch === undefined) { delete globalThis.FsbCapabilityFetch; } else { globalThis.FsbCapabilityFetch = priorFetch; }

  console.log('\nprovider-parity: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed > 0 ? 1 : 0);
}

run().catch(function (err) {
  failed++;
  console.error('  FAIL: test harness threw:', err && err.stack ? err.stack : err);
  console.log('\nprovider-parity: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(1);
});
