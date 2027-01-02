// FSB Modern Dashboard Control Panel Script

function fsbUiLine(english, subs) {
  if (globalThis.fsbUiLocale && typeof fsbUiLocale.line === 'function') return fsbUiLocale.line(english, subs);
  if (!english || typeof english !== 'string') return english;
  if (!subs) return english;
  return english.replace(/\$([A-Za-z0-9_]+)\$/g, function (all, name) {
    var value = subs[name] != null ? subs[name] : subs[name.toLowerCase()];
    if (value && typeof value === 'object' && typeof value.english === 'string') return fsbUiLine(value.english, value.subs);
    return value == null ? all : String(value);
  });
}

function fsbUiSet(node, english, subs) {
  if (!node) return;
  if (globalThis.fsbUiLocale && typeof fsbUiLocale.markExact === 'function') fsbUiLocale.markExact(node, english, subs);
  else node.textContent = subs ? fsbUiLine(english, subs) : english;
}

// Voice transcription modes (utils/voice-models.js has the order each one means).
// Automatic is the default, and a missing or unknown value reads as it.
const STT_PROVIDERS = ['auto', 'fsb', 'browser', 'whisper'];
function normalizeSttProvider(value) {
  return STT_PROVIDERS.includes(value) ? value : 'auto';
}

// Escapes quotes as well as markup, so the result is safe in text and attributes.
// The quotes are written as \u0022 and \u0027 so tests that lift this function
// out by scanning for quotes stay aligned.
function fsbUiEscape(value) {
  return String(value == null ? '' : value).replace(/[&<>\u0022\u0027]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// The catalog key for an English template, when the page registers one.
function fsbUiExactKey(english) {
  const exact = globalThis.fsbUiLocale && fsbUiLocale.exact;
  return exact && typeof english === 'string' && Object.prototype.hasOwnProperty.call(exact, english) ? exact[english] : null;
}

// Substitutions as stored on a live node. JSON turns NaN and Infinity into
// null, so non-finite numbers are kept as their string form.
function fsbUiSubsJson(subs) {
  return JSON.stringify(subs, (name, value) => (typeof value === 'number' && !Number.isFinite(value) ? String(value) : value));
}

// Control panel copy for HTML templates, in text positions only (never inside
// an attribute or a node that fsbUiSet() writes later). Catalog copy is
// wrapped in a live node, the same one fill() writes, so a language change
// rewrites it in place.
function fsbUiHtml(english, subs) {
  const shown = fsbUiEscape(fsbUiLine(english, subs));
  const key = fsbUiExactKey(english);
  if (!key) return shown;
  let attrs = ' data-i18n-live="' + fsbUiEscape(key) + '" data-i18n-en="' + fsbUiEscape(english) + '"';
  if (subs && typeof subs === 'object') attrs += ' data-i18n-subs="' + fsbUiEscape(fsbUiSubsJson(subs)) + '"';
  return '<span' + attrs + ' data-i18n-shown="' + shown + '">' + shown + '</span>';
}

// A tooltip for an HTML template. The data-i18n-attr key lets apply() rewrite
// it after a language change.
function fsbUiTitle(english) {
  const title = 'title="' + fsbUiEscape(fsbUiLine(english)) + '"';
  const key = fsbUiExactKey(english);
  return key ? title + ' data-i18n-attr="title:' + fsbUiEscape(key) + '"' : title;
}

// Default settings
const defaultSettings = {
  providerKind: 'api',
  agentProviderId: '',
  // The free trial (utils/fsb-trial.js), as in config/config.js.
  modelProvider: 'fsb',
  modelName: 'deepseek/deepseek-v4.1-flash-1214',
  apiKey: '',
  geminiApiKey: '',
  openaiApiKey: '',
  anthropicApiKey: '',
  customApiKey: '',
  customEndpoint: '',
  openrouterApiKey: '',
  lmstudioBaseUrl: 'http://localhost:1234',
  speedMode: 'normal', // Legacy support
  maxIterations: 100,
  debugMode: false,
  // DOM Optimization settings
  elementCacheSize: 200,
  animatedActionHighlights: true,
  // Vault (Beta): sign in with saved logins; the first saved login turns it on
  enableLogin: false,
  // Vault (Beta): fill saved cards; the first saved card turns it on
  enableSavedPayments: false,
  // Who turns speech into words; read by utils/voice-session.js
  sttProvider: 'auto',
  // Extension-wide microphone feature switch, off until the user
  // turns it on. Chrome stores the actual origin permission separately.
  voiceInputEnabled: false,
  // Continuous voice mode; it also needs voice input and an OpenRouter key.
  voiceContinuous: false,
  // Phase 241 D-05 / POOL-05: max simultaneous agents (range 1-64, fallback 8).
  fsbAgentCap: 8,
  // Max simultaneous trigger watches (range 1-64, default 8).
  fsbTriggerCap: 8,
  // Phase 245 D-07: global toggle for action change_report emission. When
  // false, the dispatcher skips harvest instrumentation entirely (zero
  // overhead) and action tool responses revert to pre-Phase-245 shape.
  fsbChangeReportsEnabled: true,
  // Exact-fidelity MCP replay is opt-out. Saved MCP sessions age out
  // independently of Autopilot history.
  fsbMcpSessionRecordingEnabled: true,
  fsbMcpSessionRetentionDays: 30,
  // Page recordings for look-only session playback (MCP and Autopilot).
  fsbPageRecordingEnabled: true,
  // Agent tabs keep rendering while hidden (utils/visibility-lease.js). Its
  // switch saves as it changes, outside Save.
  fsbBackgroundRenderingEnabled: true,
  // The toolbar icon opens the search engine's homepage where the bar cannot be
  // drawn (utils/heads-up-controller.js). Its switch saves as it changes too.
  fsbIconOpensSearch: true
};

let fsbRecommendedAgentCap = defaultSettings.fsbAgentCap;

function getAgentCapRecommendationModule() {
  return (typeof globalThis !== 'undefined' && globalThis.FsbAgentCapRecommendation)
    ? globalThis.FsbAgentCapRecommendation
    : null;
}

function clampAgentCapValue(value, fallbackValue) {
  const helper = getAgentCapRecommendationModule();
  if (helper && typeof helper.clampAgentCap === 'function') {
    return helper.clampAgentCap(value, fallbackValue);
  }
  let raw = (typeof value === 'number') ? value : parseInt(value, 10);
  if (!Number.isFinite(raw)) raw = Number.isFinite(fallbackValue) ? fallbackValue : defaultSettings.fsbAgentCap;
  raw = Math.floor(raw);
  if (raw < 1) return 1;
  if (raw > 64) return 64;
  return raw;
}

function clampMcpSessionRetentionDays(value) {
  let days = (typeof value === 'number') ? value : parseInt(value, 10);
  if (!Number.isFinite(days)) days = defaultSettings.fsbMcpSessionRetentionDays;
  days = Math.floor(days);
  if (days < 1) return 1;
  if (days > 365) return 365;
  return days;
}

async function resolveRecommendedAgentCap() {
  const helper = getAgentCapRecommendationModule();
  if (helper && typeof helper.getRecommendedAgentCap === 'function') {
    try {
      return clampAgentCapValue(await helper.getRecommendedAgentCap(), defaultSettings.fsbAgentCap);
    } catch (_e) {
      return defaultSettings.fsbAgentCap;
    }
  }
  return defaultSettings.fsbAgentCap;
}

function updateAgentCapResetLabel() {
  if (!elements.fsbAgentCapReset) return;
  const english = 'Reset to recommended ($COUNT$)';
  const subs = { count: fsbRecommendedAgentCap };
  // The button carries a leading <i> icon -- write into the inner label span
  // so re-renders don't wipe it out via a bare .textContent = on the button.
  const label = elements.fsbAgentCapReset.querySelector('.form-secondary-btn__label') || elements.fsbAgentCapReset;
  const locale = globalThis.fsbUiLocale;
  const key = locale && locale.exact && locale.exact[english];
  if (key && typeof locale.fill === 'function') locale.fill(label, key, english, subs);
  else label.textContent = fsbUiLine(english, subs);
}

function setAgentCapControlValue(value) {
  const capValue = clampAgentCapValue(value, fsbRecommendedAgentCap);
  if (elements.fsbAgentCap) {
    elements.fsbAgentCap.value = String(capValue);
    refreshStepper(elements.fsbAgentCap);
  }
  if (elements.fsbAgentCapDisplay) elements.fsbAgentCapDisplay.textContent = String(capValue);
  updateAgentCapResetLabel();
}

// Available models - sourced from config.js (loaded before this script) with custom provider added
const availableModels = {
  ...config.availableModels,
  custom: [
    { id: 'custom-model', name: 'Custom Model', description: 'Enter your model name below' }
  ]
};

const HOSTED_API_KEY_INPUT_IDS = Object.freeze({
  xai: 'apiKey',
  gemini: 'geminiApiKey',
  openai: 'openaiApiKey',
  anthropic: 'anthropicApiKey',
  openrouter: 'openrouterApiKey'
});

function isHostedApiProvider(provider) {
  return Object.prototype.hasOwnProperty.call(HOSTED_API_KEY_INPUT_IDS, provider);
}

// The FSB free trial (utils/fsb-trial.js): one model on FSB's server, no key.
function isFsbTrialProvider(provider) {
  return !!globalThis.FsbTrial && provider === FsbTrial.PROVIDER;
}

// The model saved for a provider whose list shows none: the provider's own
// default, so the trial's model is never written beside another provider.
function fallbackModelFor(provider) {
  const own = typeof Config !== 'undefined' && Config.DEFAULT_MODELS ? Config.DEFAULT_MODELS[provider] : '';
  return own || (provider === defaultSettings.modelProvider ? defaultSettings.modelName : '');
}

function getHostedApiKeyValue(provider) {
  const inputId = HOSTED_API_KEY_INPUT_IDS[provider];
  if (!inputId || typeof document === 'undefined') return '';
  const input = document.getElementById(inputId);
  return input && typeof input.value === 'string' ? input.value.trim() : '';
}

// Dashboard state
const dashboardState = {
  currentSection: 'dashboard',
  hasUnsavedChanges: false,
  // The user changed something. The Save bar also shows without that, when the
  // saved model is gone and the form offers another: leaving then loses nothing.
  changedByUser: false,
  // Counts the changes, so a save can tell one made while Chrome was storing.
  changes: 0,
  connectionStatus: 'checking',
  // The time range the user picked for the figures, or '' for all of them.
  analyticsRange: '',
  // The usage list changed while another section was open.
  analyticsNeedsRefresh: false
};

// The visible selector may contain either kind, while the saved API and agent
// choices remain separate so an agent id never reaches API provider code.
const providerPanelState = {
  providerKind: 'api',
  modelProvider: defaultSettings.modelProvider,
  agentProviderId: '',
  requiresProviderReselection: false,
  retiredAgentProviderId: '',
};
let grokBuildAuthState = 'unknown';
let grokBuildAuthRequest = null;

let providerSettingsModelLoadTimer = null;
let providerSettingsLoadGeneration = 0;
// The newest loadSettings() call, and whether the form holds what storage does.
// Until then it shows the page's own defaults and empty keys, which a Save
// would put over the stored ones.
let settingsLoads = 0;
let settingsLoaded = false;
let settingsReadError = '';
let unopenedKeys = [];   // saved provider keys that could not be decrypted, by their setting's name
let voiceInputSettingsController = null;
let persistedVoiceInputEnabled = defaultSettings.voiceInputEnabled;
// Mirror of the provider selection currently in chrome.storage.local. A save
// that leaves all three fields exactly as they already are carries nothing new
// to verify, so it is exempt from the live-model-list gate below.
let persistedProviderSelection = {
  providerKind: defaultSettings.providerKind,
  modelProvider: defaultSettings.modelProvider,
  modelName: defaultSettings.modelName
};

// Initialize analytics
let analytics = null;

// Statistics data
const statsData = {
  logs: []
};

// DOM elements
const elements = {};

// Initialize dashboard
document.addEventListener('DOMContentLoaded', initializeDashboard);

function initializeDashboard() {
  console.log('FSB Control Panel initializing...');

  const versionLabel = document.querySelector('.fsb-foot-ver');
  if (versionLabel) {
    versionLabel.textContent = `▽${chrome.runtime.getManifest().version}`;
  }
  
  // Cache DOM elements
  cacheElements();
  initializeYourVoice();

  // What the build has. Enterprise mode comes and goes: followEnterpriseMode().
  const platformCaps = globalThis.FsbPlatform?.built;
  if (platformCaps?.builtInAI === false) {
    configureMcpOnlySettings();
  } else {
    if (platformCaps?.delegation === false) configureWithoutAgents();
    // Chrome's search API decides where the icon leads. Safari has none, so its
    // user picks the engine.
    if (globalThis.FsbPlatform?.id === 'safari') configureSearchEngine();
    // Track the microphone grant independently from the saved FSB feature
    // preference.
    initializeVoiceInputSettings();
  }
  // An older MCP server's card fill is approved here, whichever way tasks run.
  initializeCardApproval();
  // With or without the autopilot: a setting this browser has no use for.
  if (platformCaps?.cdp === false) configureWithoutBackgroundRendering();
  if (globalThis.FsbPlatform?.id === 'safari') configureWithoutExtensionsPage();
  
  // Initialize analytics
  analytics = new FSBAnalytics();
  window.analytics = analytics; // Make globally available
  
  console.log('Options page: Analytics created, waiting for initialization...');
  
  // Setup event listeners
  setupEventListeners();
  setupPillPositionPicker();

  // Wire up minus/value/plus numeric steppers
  initFsbSteppers();

  // Wire up sidebar magnetic-dock hover
  initSidebarProximity();

  // Load saved settings
  loadSettings();

  // Replace native <select>s with the custom dropdown widget. Runs after
  // loadSettings() so each select's current .value/.selected already
  // reflects the persisted setting when the widget reads its initial state.
  initFsbSelects();

  // The widget copies option text once, so re-copy it whenever the locale
  // translates the hidden native options (after boot and on every change).
  if (globalThis.fsbUiLocale && typeof fsbUiLocale.onChange === 'function') fsbUiLocale.onChange(refreshFsbSelectOptions);
  refreshFsbSelectOptions();
  // The trial's amounts and dates are written in the page's language, which is
  // known only after boot and may change.
  if (globalThis.fsbUiLocale && typeof fsbUiLocale.onChange === 'function') {
    fsbUiLocale.onChange(() => { renderFsbTrial().catch(() => {}); void renderSttQuota(); void renderMemoryStorage(); });
  }

  // Initialize sections
  initializeSessionHistory();
  initializeSections();
  followEnterpriseMode();

  // Setup theme
  setupTheme();
  
  // Initialize logs
  initializeLogs();

  // Initialize analytics chart after initialization completes
  if (analytics) {
    analytics.initPromise.then(() => {
      console.log('Options page: Analytics initialized, setting up dashboard...');
      analytics.initializeChart();
      // The chart draws its labels on a canvas, so a language change has to
      // re-label it directly.
      if (globalThis.fsbUiLocale && typeof fsbUiLocale.onChange === 'function') {
        fsbUiLocale.onChange(() => analytics.updateChartLocale());
      }
      analytics.updateDashboard();
      loadDashboardCostBreakdown();
    }).catch(error => {
      console.error('Options page: Analytics initialization failed:', error);
    });
  }

  console.log('FSB Control Panel initialized successfully');
}

// Card approval for an older MCP server, which cannot wait for FSB's prompt
// on the page (vault/vault-fill.js requestPaymentConfirmation). The worker sends the prompt over the
// fsb-card-approval port, and Fill card arms only after the delay it names.
function initializeCardApproval() {
  const dialog = document.getElementById('cardApprovalDialog');
  if (!dialog) return;
  const approve = dialog.querySelector('[data-card-approve]');
  let port = null;
  let requestId = null;
  let arm = null;
  let retry = false;

  function connect() {
    if (port) { retry = true; return; }
    port = chrome.runtime.connect({ name: 'fsb-card-approval' });
    port.onMessage.addListener(message => {
      requestId = message.requestId;
      retry = false;
      dialog.querySelector('[data-card-merchant]').textContent = message.merchant;
      dialog.querySelector('[data-card-description]').textContent =
        [message.title || message.brand, '•••• ' + message.last4].join(' · ');
      approve.disabled = true;
      if (!dialog.open) dialog.showModal();
      clearTimeout(arm);
      arm = setTimeout(() => { approve.disabled = false; }, message.armMs);
    });
    port.onDisconnect.addListener(() => {
      clearTimeout(arm);
      if (dialog.open) dialog.close();
      approve.disabled = true;
      port = null;
      requestId = null;
      if (retry) { retry = false; connect(); }
    });
  }
  function answer(approved) {
    if (!port || !requestId || (approved && approve.disabled)) return;
    port.postMessage({ requestId, approved });
    approve.disabled = true;
    dialog.close();
  }
  approve.addEventListener('click', () => answer(true));
  dialog.querySelector('[data-card-decline]').addEventListener('click', () => answer(false));
  dialog.addEventListener('cancel', event => { event.preventDefault(); answer(false); });
  chrome.runtime.onMessage.addListener(message => {
    if (message?.action === 'fsbCardApprovalReady') connect();
  });
  connect();
}

// MCP-only (FsbPlatform.built.builtInAI === false): the built-in AI is off, so
// its API keys have no use. The API Configuration tab goes, and a link or hash
// naming it opens the Dashboard (normalizeSectionId). The section stays in the
// page because the settings code reads its inputs. The other settings only the
// built-in AI reads stay visible but disabled.
function configureMcpOnlySettings() {
  document.querySelector('.nav-item[data-section="api-config"]')?.remove();
  lockAutopilotSettings(true);
}

// Locks what only the built-in AI reads, or unlocks it. No value changes.
function lockAutopilotSettings(on) {
  if (on) hiddenSections.add('api-config');
  else hiddenSections.delete('api-config');
  document.querySelectorAll('[data-builtin-ai]').forEach(group => {
    if (on) {
      // A disabled fieldset also covers custom controls inserted after startup.
      const fieldset = document.createElement('fieldset');
      fieldset.className = 'builtin-ai-off';
      fieldset.disabled = true;
      group.before(fieldset);
      fieldset.append(group);
    } else {
      group.parentElement.replaceWith(group);
    }
    group.querySelectorAll('a').forEach(link => { link.inert = on; });
  });
  // Two lines name the autopilot. The locale pass rewrites a node only when its
  // text is already that key's message, so each gets the new key's English
  // first; the pass then shows it in the chosen language.
  for (const lines of [
    [['panel_32623395c6', 'Re-run the onboarding walkthrough to change your provider or MCP setup'], ['entry_install_h', 'Install the FSB MCP server']],
    [['panel_107fa062ba', 'Over MCP and in autopilot'], ['entry_label_mcp', 'MCP']]
  ]) {
    const [from, to] = on ? lines : [lines[1], lines[0]];
    const node = document.querySelector(`[data-i18n="${from[0]}"]`);
    if (!node) continue;
    node.dataset.i18n = to[0];
    node.textContent = to[1];
  }
  globalThis.fsbUiLocale?.apply?.(document);
}

// Enterprise mode turns the autopilot off while it is on (FsbPlatform.held). The
// switch is on this page and a policy can come at any time, so its settings lock
// and unlock in place: what is saved for them, and what the user has changed
// elsewhere on the page, stays.
let autopilotLocked = false;
let heldProviderLoad = null;   // the provider and its models, left for when the autopilot is back

function followEnterpriseMode() {
  globalThis.FsbEnterpriseMode?.subscribe(state => {
    const held = globalThis.FsbPlatform?.held === true;
    if (held !== autopilotLocked) {
      autopilotLocked = held;
      lockAutopilotSettings(held);
      const tab = document.querySelector('.nav-item[data-section="api-config"]');
      if (tab) tab.hidden = held;
      if (held && document.getElementById('api-config')?.classList.contains('active')) switchSection('dashboard');
    }
    showWhoLocked(held, state.managed);
    globalThis.fsbYourVoice?.locked();
    if (!held && heldProviderLoad) heldProviderLoad();
  });
}

// Each locked card says what locked it, in the words the privacy switches use.
function showWhoLocked(held, managed) {
  document.querySelectorAll('.settings-card[data-builtin-ai] .settings-card-title').forEach(title => {
    let note = title.querySelector('.enterprise-status');
    if (!note && !held) return;
    if (!note) {
      note = document.createElement('span');
      note.className = 'setting-hint enterprise-status';
      title.append(note);
    }
    note.hidden = !held;
    if (!held) return;
    if (managed) fsbUiLocale.fill(note, 'enterprise_managed', 'Managed by your organization');
    else fsbUiLocale.fill(note, 'enterprise_controlled', 'Controlled by Enterprise mode');
  });
}

// Safari (FsbPlatform.built.delegation === false): a coding agent on this Mac
// cannot run the autopilot there, because the pairing it needs goes through
// Chrome's native host. The provider list offers API providers only, and the
// line that explains the two kinds goes with the second kind.
function configureWithoutAgents() {
  document.querySelector('#modelProvider optgroup')?.remove();
  const kinds = document.querySelector('[data-i18n="panel_e69daa3849"]');
  if (kinds) kinds.hidden = true;
}

// Keeping a tab drawing behind another takes the debugger
// (utils/visibility-lease.js). Without one nothing reads the switch, so its
// card goes. Taken out and not hidden: options.css lays the cards of a group
// out as grids, which beats the hidden attribute.
function configureWithoutBackgroundRendering() {
  document.getElementById('fsbBackgroundTabsSettings')?.remove();
}

// Safari has no chrome://extensions, so the Language card's line about it goes,
// and the list no longer names it as its description.
function configureWithoutExtensionsPage() {
  document.getElementById('fsbLocaleNote')?.remove();
  document.getElementById('fsbUiLocaleSelect')?.removeAttribute('aria-describedby');
}

// Safari has no search API to ask which engine is the user's
// (FsbPlatform.searchHome), so the Toolbar Icon card gets a list to pick it
// from, and its line speaks of Safari's pages. Saved as it changes, like the
// switch above it. Runs before the selects get their menus.
function configureSearchEngine() {
  const { SEARCH_ENGINES, SEARCH_ENGINE_KEY, searchEngine } = globalThis.FsbPlatform || {};
  const list = document.getElementById('fsbSearchEngine');
  const row = document.getElementById('fsbSearchEngineRow');
  if (!SEARCH_ENGINES || !list || !row) return;
  fsbUiSet(document.getElementById('fsbIconOpensSearchDesc'),
    "Clicking FSB opens Heads up, the autopilot's bar on the page. The Start Page and a few others can't show it, so FSB opens the search engine you pick below with Heads up ready. When this is off, FSB opens the Control Panel on those pages. Default on.");
  for (const [id, engine] of Object.entries(SEARCH_ENGINES)) list.append(new Option(engine.name, id));
  row.hidden = false;
  const show = (saved) => {
    list.value = searchEngine(saved);
    list._fsbSyncLabel?.();
  };
  chrome.storage.local.get([SEARCH_ENGINE_KEY], (stored) => show(stored?.[SEARCH_ENGINE_KEY]));
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[SEARCH_ENGINE_KEY]) show(changes[SEARCH_ENGINE_KEY].newValue);
  });
  list.addEventListener('change', () => { chrome.storage.local.set({ [SEARCH_ENGINE_KEY]: list.value }); });
}

// Voice input is not in this browser yet (FsbPlatform.built.voiceInput ===
// false): its three settings are greyed out like any setting nothing reads,
// and the microphone row under them stays in use.
function configureWithoutVoiceInput() {
  const items = document.querySelectorAll('#voiceInputSettings .settings-card-content > .setting-item');
  items.forEach(item => {
    const fieldset = document.createElement('fieldset');
    fieldset.className = 'builtin-ai-off';
    fieldset.disabled = true;
    item.dataset.idleSetting = '';
    item.before(fieldset);
    fieldset.append(item);
  });
}

// Safari with the mic in its bar: FSB's Mac app hears the microphone, so the
// way that needs a page of the browser is not offered
// (FsbVoiceModels.NATIVE_WITHOUT), and the line under the choice says what is.
// Runs before the selects get their menus.
function configureNativeVoiceInput() {
  for (const engine of globalThis.FsbVoiceModels?.NATIVE_WITHOUT || []) {
    elements.sttProvider?.querySelector('option[value="' + engine + '"]')?.remove();
  }
  fsbUiSet(document.getElementById('sttStatusDesc'),
    "In Safari, voice input uses Whisper large v3 turbo on your OpenRouter key, or OpenAI's speech model on your OpenAI key. Without a key it uses your Complimentary Credits while they last. Browser speech recognition is not in Safari yet.");
}

function cacheElements() {
  // Header elements
  elements.connectionStatus = document.getElementById('connectionStatus');

  // Theme mode (System/Dark/Light segmented control, Advanced Settings)
  elements.themeModeToggle = document.getElementById('themeModeToggle');

  // Navigation
  elements.navItems = document.querySelectorAll('.nav-item');
  elements.contentSections = document.querySelectorAll('.content-section');
  
  // Form elements
  elements.modelProvider = document.getElementById('modelProvider');
  elements.apiProviderDetails = document.getElementById('apiProviderDetails');
  elements.agentProviderDetails = document.getElementById('agentProviderDetails');
  elements.agentProviderDetailsHeading = document.getElementById('agentProviderDetailsHeading');
  elements.agentProviderHelp = document.getElementById('agentProviderHelp');
  elements.retiredAgentProviderNotice = document.getElementById('retiredAgentProviderNotice');
  elements.retiredAgentProviderNoticeText = document.getElementById('retiredAgentProviderNoticeText');
  elements.grokBuildConnectionCard = document.getElementById('grokBuildConnectionCard');
  elements.grokBuildAuthStatus = document.getElementById('grokBuildAuthStatus');
  elements.grokBuildCompatibility = document.getElementById('grokBuildCompatibility');
  elements.connectGrokBuildBtn = document.getElementById('connectGrokBuildBtn');
  elements.disconnectGrokBuildBtn = document.getElementById('disconnectGrokBuildBtn');
  elements.grokBuildLoginLink = document.getElementById('grokBuildLoginLink');
  elements.claudeCodeConnectionCard = document.getElementById('claudeCodeConnectionCard');
  elements.modelSearch = document.getElementById('modelSearch');
  elements.modelName = document.getElementById('modelName');
  elements.apiKey = document.getElementById('apiKey');
  elements.geminiApiKey = document.getElementById('geminiApiKey');
  elements.xaiApiKeyGroup = document.getElementById('xaiApiKeyGroup');
  elements.geminiApiKeyGroup = document.getElementById('geminiApiKeyGroup');
  elements.maxIterations = document.getElementById('maxIterations');
  elements.maxIterationsSlider = document.getElementById('maxIterationsSlider');
  elements.maxIterationsDisplay = document.getElementById('maxIterationsDisplay');
  elements.debugMode = document.getElementById('debugMode');
  // DOM Optimization elements
  elements.elementCacheSize = document.getElementById('elementCacheSize');
  elements.elementCacheSizePreset = document.getElementById('elementCacheSizePreset');
  elements.elementCacheSizeCustom = document.getElementById('elementCacheSizeCustom');
  elements.elementCacheSizeCustomWrap = document.getElementById('elementCacheSizeCustomWrap');
  elements.elementCacheSizeDisplay = document.getElementById('elementCacheSizeDisplay');
  // Phase 241 D-05 / POOL-05: Agent Concurrency cap card.
  elements.fsbAgentCap = document.getElementById('fsbAgentCap');
  elements.fsbAgentCapDisplay = document.getElementById('fsbAgentCapDisplay');
  elements.fsbAgentCapReset = document.getElementById('fsbAgentCapReset');
  // Phase 243 Plan 04 / UI-03: validation hint + live current-active counter.
  elements.fsbAgentCapValidation = document.getElementById('fsbAgentCapValidation');
  elements.fsbAgentCapCurrentActive = document.getElementById('fsbAgentCapCurrentActive');
  // Trigger Concurrency cap card.
  elements.fsbTriggerCap = document.getElementById('fsbTriggerCap');
  elements.fsbTriggerCapDisplay = document.getElementById('fsbTriggerCapDisplay');
  elements.fsbTriggerCapReset = document.getElementById('fsbTriggerCapReset');
  elements.fsbTriggerCapValidation = document.getElementById('fsbTriggerCapValidation');
  elements.fsbTriggerCapCurrentActive = document.getElementById('fsbTriggerCapCurrentActive');
  // Phase 245 D-07: Action Change Reports global toggle.
  elements.fsbChangeReportsEnabled = document.getElementById('fsbChangeReportsEnabled');
  elements.fsbMcpSessionRecordingEnabled = document.getElementById('fsbMcpSessionRecordingEnabled');
  elements.fsbMcpSessionRetentionDays = document.getElementById('fsbMcpSessionRetentionDays');
  elements.fsbPageRecordingEnabled = document.getElementById('fsbPageRecordingEnabled');
  elements.fsbBackgroundRenderingEnabled = document.getElementById('fsbBackgroundRenderingEnabled');
  elements.fsbIconOpensSearch = document.getElementById('fsbIconOpensSearch');
  elements.animatedActionHighlights = document.getElementById('animatedActionHighlights');

  // Vault switches
  elements.enableLogin = document.getElementById('enableLogin');
  elements.enableSavedPayments = document.getElementById('enableSavedPayments');

  // Speech-to-Text
  elements.sttProvider = document.getElementById('sttProvider');
  elements.voiceInputEnabled = document.getElementById('voiceInputEnabled');
  elements.voiceContinuous = document.getElementById('voiceContinuous');
  elements.voiceInputPermissionStatus = document.getElementById('voiceInputPermissionStatus');
  elements.voiceInputPermissionDetail = document.getElementById('voiceInputPermissionDetail');
  elements.voiceInputPermissionAction = document.getElementById('voiceInputPermissionAction');
  elements.voiceInputChromeSettings = document.getElementById('voiceInputChromeSettings');

  // Button elements
  elements.toggleApiKey = document.getElementById('toggleApiKey');
  elements.fullApiTest = document.getElementById('fullApiTest');
  elements.testResults = document.getElementById('testResults');
  elements.successRate = document.getElementById('successRate');

  // API Status Card
  elements.apiStatusCard = document.getElementById('apiStatusCard');
  
  // Logs
  elements.logsDisplay = document.getElementById('logsDisplay');
  elements.clearLogs = document.getElementById('clearLogs');
  elements.exportLogs = document.getElementById('exportLogs');
  elements.logLevel = document.getElementById('logLevel');
  
  // Save bar
  elements.saveBar = document.getElementById('saveBar');
  elements.saveBtn = document.getElementById('saveBtn');
  elements.discardBtn = document.getElementById('discardBtn');
  
  // Status toast
  elements.statusToast = document.getElementById('statusToast');

  // Phase 30 (GOV-07/GOV-08): Consent & Audit section. These render/persist
  // straight to the dedicated consent + audit stores (NOT defaultSettings / the
  // Save bar). The segmented control + mutating toggle write FsbConsentPolicyStore;
  // the audit table reads the redacted FsbAuditLog ring; the Sensitive/Blocked
  // badges read FsbServiceDenylist.classify -- the SAME source the gate enforces.
  elements.consentDefaultModeToggle = document.getElementById('consentDefaultModeToggle');
  elements.consentOriginList = document.getElementById('consentOriginList');
  elements.consentOriginEmptyState = document.getElementById('consentOriginEmptyState');
  elements.consentOriginRowTemplate = document.getElementById('consentOriginRowTemplate');
  elements.pendingRequestList = document.getElementById('pendingRequestList');
  elements.pendingRequestEmptyState = document.getElementById('pendingRequestEmptyState');
  elements.pendingRequestRowTemplate = document.getElementById('pendingRequestRowTemplate');
  elements.pendingRequestCount = document.getElementById('pendingRequestCount');
  elements.auditLogTable = document.getElementById('auditLogTable');
  elements.auditLogBody = document.getElementById('auditLogBody');
  elements.auditLogEmptyRow = document.getElementById('auditLogEmptyRow');
  elements.auditExportBtn = document.getElementById('auditExportBtn');
  elements.auditClearBtn = document.getElementById('auditClearBtn');
}

function initializeVoiceInputSettings() {
  const module = (typeof globalThis !== 'undefined')
    ? globalThis.FSBVoiceInputSettings
    : null;
  if (!module || typeof module.VoiceInputSettingsController !== 'function') return;

  const caps = globalThis.FsbPlatform?.built;
  if (caps?.voiceInput === false) configureWithoutVoiceInput();
  if (caps?.micHost === 'native') {
    if (caps.voiceInput !== false) configureNativeVoiceInput();
    // Safari: the microphone belongs to FSB's Mac app, so the panel shows what
    // macOS says about it and tests it. Chrome's grant has no part in it.
    new module.NativeMicSettingsController({
      statusElement: elements.voiceInputPermissionStatus,
      detailElement: elements.voiceInputPermissionDetail,
      testButton: elements.voiceInputPermissionAction,
      hide: [elements.voiceInputChromeSettings, document.querySelector('.voice-permission-note')],
      write: fsbUiSet,
      connect: () => chrome.runtime.connect({ name: module.NATIVE_PORT })
    }).init();
    return;
  }

  voiceInputSettingsController = new module.VoiceInputSettingsController({
    statusElement: elements.voiceInputPermissionStatus,
    detailElement: elements.voiceInputPermissionDetail,
    permissionButton: elements.voiceInputPermissionAction,
    settingsButton: elements.voiceInputChromeSettings,
    onError: (message) => showToast(message, 'error')
  });
  void voiceInputSettingsController.init();
}

// Whom voice input listens to, and the page Your voice (your-voice.js). In
// Safari nothing tells voices apart, so neither is there.
function initializeYourVoice() {
  const { FSBYourVoice: module, FsbVoicePrints: prints, FsbPlatform: platform } = globalThis;
  if (!module || !prints || platform?.built?.micHost === 'native') {
    hiddenSections.add('your-voice');
    document.getElementById('your-voice')?.remove();
    document.getElementById('voiceWho')?.remove();
    return;
  }
  const yourVoice = new module.YourVoiceController({
    prints,
    // A build without the autopilot has no voice input either.
    tells: async () => platform?.built?.builtInAI !== false && await prints.tells(),
    held: () => globalThis.FsbPlatform?.held === true,
    connect: () => chrome.runtime.connect({ name: module.PORT }),
    hears: fsbHearsOnlyMe,
    hearsBy: fsbHearsOnlyMeBy(),
    show: (section) => switchSection(section),
    askForMicrophone: () => voiceInputSettingsController?.openPermissionPage(),
    write: (node, key, english, subs) => { fsbUiLocale.fill(node, key, english, subs); },
    stored: (keys) => chrome.storage.local.get(keys),
    onStored: (listener) => { chrome.storage.onChanged.addListener(listener); },
    document
  });
  globalThis.fsbYourVoice = yourVoice;
  void yourVoice.init();
  // How much of a voice is learnt is a number in the page's language.
  globalThis.fsbUiLocale?.onChange?.(() => yourVoice.render());
}

function getProviderPanelHelper() {
  const helper = (typeof globalThis !== 'undefined') ? globalThis.FSBProvidersPanel : null;
  return helper
    && typeof helper.isApiProvider === 'function'
    && typeof helper.isAgentProvider === 'function'
    && typeof helper.normalizeSettings === 'function'
    ? helper
    : null;
}

function getAgentProviderLabel(providerId) {
  const fallback = {
    'claude-code': 'Claude Code',
    'grok-build': 'Grok Build',
    codex: 'Codex',
    opencode: 'OpenCode'
  };
  const registry = (typeof globalThis !== 'undefined')
    ? globalThis.FsbDelegationProviders
    : null;
  try {
    const provider = registry && typeof registry.get === 'function'
      ? registry.get(providerId)
      : null;
    if (provider && provider.id === providerId && typeof provider.label === 'string') {
      return provider.label;
    }
  } catch (_error) {
    // Fall back to the static labels used by the selector.
  }
  return fallback[providerId] || 'Agent CLI';
}

function renderProviderKind() {
  const requiresProviderReselection = providerPanelState.requiresProviderReselection === true;
  const showAgentDetails = providerPanelState.providerKind === 'agent'
    && !requiresProviderReselection;
  const showGrokBuild = showAgentDetails
    && providerPanelState.agentProviderId === 'grok-build';
  const showClaudeCode = showAgentDetails
    && providerPanelState.agentProviderId === 'claude-code';
  if (elements.apiProviderDetails) {
    elements.apiProviderDetails.hidden = showAgentDetails || requiresProviderReselection;
  }
  if (elements.agentProviderDetails) elements.agentProviderDetails.hidden = !showAgentDetails;
  if (elements.retiredAgentProviderNotice) {
    elements.retiredAgentProviderNotice.hidden = !requiresProviderReselection;
  }
  if (requiresProviderReselection && elements.retiredAgentProviderNoticeText) {
    const retiredLabel = getAgentProviderLabel(providerPanelState.retiredAgentProviderId);
    fsbUiSet(elements.retiredAgentProviderNoticeText,
      '$NAME$ is no longer available for Autopilot. Select and save another provider before starting a new task.',
      { name: retiredLabel });
  }
  if (elements.fullApiTest) {
    elements.fullApiTest.hidden = requiresProviderReselection;
    // One-directional: only ever force the button off here. Enabling it belongs
    // to the discovery layer, whose _renderMissingApiKey/_renderLoading path runs
    // synchronously inside runDiscovery() immediately before setProviderSelection
    // calls this, so an unconditional write would undo the block it just set.
    if (requiresProviderReselection) elements.fullApiTest.disabled = true;
  }
  if (elements.grokBuildConnectionCard) elements.grokBuildConnectionCard.hidden = !showGrokBuild;
  if (elements.claudeCodeConnectionCard) elements.claudeCodeConnectionCard.hidden = !showClaudeCode;
  if (showAgentDetails) {
    const label = getAgentProviderLabel(providerPanelState.agentProviderId);
    if (elements.agentProviderDetailsHeading) {
      fsbUiSet(elements.agentProviderDetailsHeading, '$NAME$ connection', { name: label });
    }
    if (elements.agentProviderHelp) {
      if (showGrokBuild) {
        fsbUiSet(elements.agentProviderHelp, 'FSB uses a separate private Grok profile. Connect SuperGrok with browser OAuth; no API key or model selection is used.');
      } else {
        fsbUiSet(elements.agentProviderHelp, 'FSB uses $NAME$\'s existing local sign-in. Test Connection sends one small no-tools validation request.', { name: label });
      }
    }
  }
  if (showGrokBuild) {
    renderGrokBuildAuthState(grokBuildAuthState);
    if (!grokBuildAuthRequest) void refreshGrokBuildAuthStatus();
  }
}

function safeGrokBuildLoginUrl(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 2048) return null;
  try {
    const parsed = new URL(value);
    const allowed = {
      'auth.x.ai': true,
      'accounts.x.ai': true,
      'grok.com': true,
      'auth.grok.com': true
    };
    if (parsed.hash !== ''
        || Array.from(parsed.searchParams.keys()).some((key) => (
          /(?:token|secret|password|credential|api[_-]?key|authorization)/i.test(key)
        ))) return null;
    return parsed.protocol === 'https:'
      && parsed.username === ''
      && parsed.password === ''
      && Object.prototype.hasOwnProperty.call(allowed, parsed.hostname.toLowerCase())
      ? parsed.toString()
      : null;
  } catch (_error) {
    return null;
  }
}

function renderGrokBuildAuthState(state, progressState) {
  const safeState = state === 'oauth' || state === 'unauthenticated' ? state : 'unknown';
  const labels = {
    oauth: 'Connected with browser OAuth',
    unauthenticated: 'Not connected',
    unknown: 'Sign-in status unavailable'
  };
  const progressLabels = {
    opening_browser: 'Opening Grok sign-in...',
    waiting: 'Waiting for browser sign-in...',
    authenticated: 'Connected with browser OAuth',
    failed: 'Sign-in failed',
    cancelled: 'Sign-in cancelled'
  };
  // Derive the pill's state from whichever label actually renders, so a progress
  // label never contradicts the dot beside it.
  const progressLabel = progressLabels[progressState];
  const connected = progressLabel
    ? progressState === 'authenticated'
    : safeState === 'oauth';
  if (elements.grokBuildAuthStatus) {
    fsbUiSet(elements.grokBuildAuthStatus, progressLabel || labels[safeState]);
    if (elements.grokBuildAuthStatus.dataset) {
      elements.grokBuildAuthStatus.dataset.state = connected ? 'on' : 'off';
    }
  }
  const busy = progressState === 'opening_browser' || progressState === 'waiting';
  if (elements.connectGrokBuildBtn) {
    elements.connectGrokBuildBtn.hidden = safeState === 'oauth';
    elements.connectGrokBuildBtn.disabled = busy;
  }
  if (elements.disconnectGrokBuildBtn) {
    elements.disconnectGrokBuildBtn.hidden = safeState !== 'oauth';
    elements.disconnectGrokBuildBtn.disabled = busy;
  }
  if (elements.grokBuildLoginLink && progressState !== 'waiting') {
    elements.grokBuildLoginLink.hidden = true;
    elements.grokBuildLoginLink.removeAttribute('href');
  }
}

function grokBuildDisconnectFailureMessage(errorCode) {
  if (errorCode === 'provider_auth_locked') {
    return 'Grok Build could not disconnect while a task is active';
  }
  if (errorCode === 'provider_auth_timeout') {
    return 'Grok Build did not answer the disconnect in time. Check the sign-in status before trying again.';
  }
  if (errorCode === 'provider_auth_failed') {
    return 'Grok Build could not disconnect. Try again.';
  }
  return 'Grok Build could not disconnect: the local agent service is unavailable';
}

// Mirrors GrokBuildAuthBeginReason in mcp/src/agent-providers/grok-auth.ts. A
// stale version pin used to surface here as a bare "Sign-in failed", which reads
// as an account problem and sends people round the sign-in loop forever.
function grokBuildSignInFailureMessage(reason, errorCode) {
  if (errorCode === 'provider_auth_timeout') {
    return 'Grok Build did not answer the sign-in in time. Refresh status before trying again.';
  }
  if (errorCode && errorCode !== 'provider_auth_failed') {
    return 'Grok Build could not sign in: the local agent service is unavailable';
  }
  if (reason === 'version_unsupported') {
    return 'Grok Build sign-in is blocked because the installed Grok CLI is not the version FSB supports. Your account is fine. Check the compatibility badge, then install a supported CLI.';
  }
  if (reason === 'provider_auth_locked') {
    return 'Grok Build cannot sign in while a task is running. Wait for the run to finish, then try again.';
  }
  if (reason === 'session_cleanup_blocked') {
    return 'Grok Build could not clean up a previous session, so sign-in is blocked. Refresh status to retry cleanup.';
  }
  if (reason === 'sandbox_unavailable') {
    return 'The Grok CLI could not start the strict sandbox FSB requires. Resolve the local sandbox environment problem, then try again.';
  }
  if (reason === 'capability_missing') {
    return 'This CLI does not provide the capabilities FSB requires.';
  }
  if (reason === 'isolation_unavailable') {
    return 'FSB could not verify that this CLI is isolated from external configuration and tools.';
  }
  if (reason === 'agent_protocol_drift') {
    return 'This CLI returned an incompatible protocol response.';
  }
  if (reason === 'binary_changed') {
    return 'The CLI changed during verification. Refresh status to verify the updated executable.';
  }
  if (reason === 'adapter_unavailable') {
    return 'FSB could not run the Grok CLI. Check that it is installed, then refresh status.';
  }
  if (reason === 'cancelled') return 'Grok Build sign-in was cancelled';
  return 'Grok Build sign-in did not complete';
}

function applyGrokBuildAuthProgress(message) {
  if (!message
      || message.type !== 'FSB_GROK_BUILD_AUTH_PROGRESS'
      || message.providerId !== 'grok-build') return;
  const safeProgress = {
    opening_browser: true,
    waiting: true,
    authenticated: true,
    failed: true,
    cancelled: true
  };
  if (!Object.prototype.hasOwnProperty.call(safeProgress, message.state)) return;
  const loginUrl = safeGrokBuildLoginUrl(message.url);
  if (elements.grokBuildLoginLink) {
    if (message.state === 'waiting' && loginUrl) {
      elements.grokBuildLoginLink.href = loginUrl;
      elements.grokBuildLoginLink.hidden = false;
    } else {
      elements.grokBuildLoginLink.hidden = true;
      elements.grokBuildLoginLink.removeAttribute('href');
    }
  }
  if (message.state === 'authenticated') grokBuildAuthState = 'oauth';
  renderGrokBuildAuthState(grokBuildAuthState, message.state);
}

async function refreshGrokBuildAuthStatus() {
  if (globalThis.FsbPlatform?.caps?.builtInAI === false || globalThis.FsbPlatform?.caps?.delegation === false) return;
  if (grokBuildAuthRequest) return grokBuildAuthRequest;
  const request = (async () => {
    try {
      const response = await chrome.runtime.sendMessage({ action: 'getGrokBuildAuthStatus' });
      grokBuildAuthState = response
        && response.success === true
        && (response.state === 'oauth' || response.state === 'unauthenticated')
        ? response.state
        : 'unknown';
      renderGrokBuildAuthState(grokBuildAuthState);
      return grokBuildAuthState;
    } catch (_error) {
      grokBuildAuthState = 'unknown';
      renderGrokBuildAuthState(grokBuildAuthState);
      return grokBuildAuthState;
    } finally {
      grokBuildAuthRequest = null;
    }
  })();
  grokBuildAuthRequest = request;
  return request;
}

async function beginGrokBuildAuth() {
  if (grokBuildAuthRequest) return grokBuildAuthRequest;
  renderGrokBuildAuthState(grokBuildAuthState, 'opening_browser');
  const request = (async () => {
    try {
      const response = await chrome.runtime.sendMessage({ action: 'beginGrokBuildAuth' });
      // The daemon answers 'unknown' when the sign-in could not be attempted at
      // all -- a delegated run holds the profile, session cleanup is blocked, or
      // the CLI is outside the supported version -- which is not the same as
      // being signed out. Keep the three states distinct here exactly as
      // refreshGrokBuildAuthStatus does, so a refusal never relabels a
      // still-connected profile as "Not connected".
      grokBuildAuthState = response
        && response.success === true
        && (response.state === 'oauth' || response.state === 'unauthenticated')
        ? response.state
        : 'unknown';
      const reason = response && typeof response.reason === 'string' ? response.reason : '';
      const errorCode = response && typeof response.errorCode === 'string'
        ? response.errorCode
        : '';
      if (grokBuildAuthState === 'oauth') {
        renderGrokBuildAuthState(grokBuildAuthState, 'authenticated');
        showToast('Grok Build connected to the private FSB profile', 'success');
      } else {
        renderGrokBuildAuthState(grokBuildAuthState,
          reason === 'cancelled' ? 'cancelled' : 'failed');
        showToast(grokBuildSignInFailureMessage(reason, errorCode), 'error');
      }
      return grokBuildAuthState;
    } catch (_error) {
      grokBuildAuthState = 'unknown';
      renderGrokBuildAuthState(grokBuildAuthState, 'failed');
      showToast('Grok Build sign-in failed', 'error');
      return grokBuildAuthState;
    } finally {
      grokBuildAuthRequest = null;
    }
  })();
  grokBuildAuthRequest = request;
  return request;
}

async function disconnectGrokBuildAuth() {
  if (grokBuildAuthRequest) return grokBuildAuthRequest;
  if (!window.confirm(fsbUiLine('Disconnect the private FSB Grok Build profile? Your normal Grok login is unchanged.'))) {
    return grokBuildAuthState;
  }
  const request = (async () => {
    try {
      const response = await chrome.runtime.sendMessage({ action: 'logoutGrokBuildAuth' });
      if (!response || response.success !== true || response.state !== 'unauthenticated') {
        renderGrokBuildAuthState(grokBuildAuthState);
        showToast(grokBuildDisconnectFailureMessage(
          response && typeof response.errorCode === 'string' ? response.errorCode : ''
        ), 'error');
        return grokBuildAuthState;
      }
      grokBuildAuthState = 'unauthenticated';
      if (elements.grokBuildLoginLink) {
        elements.grokBuildLoginLink.hidden = true;
        elements.grokBuildLoginLink.removeAttribute('href');
      }
      renderGrokBuildAuthState(grokBuildAuthState);
      showToast('Grok Build disconnected from FSB', 'success');
      return grokBuildAuthState;
    } catch (_error) {
      renderGrokBuildAuthState(grokBuildAuthState);
      showToast(grokBuildDisconnectFailureMessage(''), 'error');
      return grokBuildAuthState;
    } finally {
      grokBuildAuthRequest = null;
    }
  })();
  grokBuildAuthRequest = request;
  return request;
}

function runApiProviderSelectionPath(provider, previousSelection) {
  const ui = (typeof globalThis !== 'undefined') ? globalThis.FSBDiscoveryUI : null;
  if (ui && ui.IN_SCOPE_PROVIDERS && ui.IN_SCOPE_PROVIDERS[provider]) {
    const discoveryOptions = { previousSelection: previousSelection };
    const discoveryPromise = ui.runDiscovery(provider, discoveryOptions);
    updateApiKeyVisibility(provider);
    return discoveryPromise;
  } else {
    updateModelOptions(provider);
    updateApiKeyVisibility(provider);
    if (ui && typeof ui.setControlsDisabled === 'function') {
      ui.setControlsDisabled(false);
    }
    return Promise.resolve({ ok: true, provider: provider, source: 'static' });
  }
}

function invalidateProviderDiscovery(restoreUi) {
  const ui = (typeof globalThis !== 'undefined') ? globalThis.FSBDiscoveryUI : null;
  if (ui && typeof ui.invalidateDiscovery === 'function') {
    ui.invalidateDiscovery({ restoreUi: restoreUi === true });
  }
}

function cancelPendingProviderSettingsModelLoad() {
  providerSettingsLoadGeneration += 1;
  if (providerSettingsModelLoadTimer !== null) {
    clearTimeout(providerSettingsModelLoadTimer);
    providerSettingsModelLoadTimer = null;
  }
}

function setProviderSelection(kind, id, { markDirty = true } = {}) {
  const helper = getProviderPanelHelper();
  if (!helper) return false;
  const validSelection = kind === 'api'
    ? helper.isApiProvider(id)
    : (kind === 'agent' && helper.isAgentProvider(id));
  if (!validSelection) return false;

  if (markDirty) cancelPendingProviderSettingsModelLoad();
  const previousKind = providerPanelState.providerKind;
  const previousId = previousKind === 'agent'
    ? providerPanelState.agentProviderId
    : providerPanelState.modelProvider;
  if (previousKind !== kind || previousId !== id) {
    invalidateProviderDiscovery(kind === 'agent');
  }
  providerPanelState.requiresProviderReselection = false;
  providerPanelState.retiredAgentProviderId = '';

  if (kind === 'api') {
    const previousSelection = previousKind === 'api' && previousId === id
      ? elements.modelName?.value
      : '';
    providerPanelState.providerKind = 'api';
    providerPanelState.modelProvider = id;
    if (elements.modelProvider) elements.modelProvider.value = id;
    const discoveryPromise = runApiProviderSelectionPath(id, previousSelection);
    renderProviderKind();
    if (typeof syncFsbSelectLabels === 'function') syncFsbSelectLabels();
    if (markDirty) markUnsavedChanges();
    return discoveryPromise;
  } else {
    providerPanelState.providerKind = 'agent';
    providerPanelState.agentProviderId = id;
    if (elements.modelProvider) elements.modelProvider.value = id;
    const ui = (typeof globalThis !== 'undefined') ? globalThis.FSBDiscoveryUI : null;
    if (ui && typeof ui.setControlsDisabled === 'function') {
      ui.setControlsDisabled(false);
    }
  }

  renderProviderKind();
  if (typeof syncFsbSelectLabels === 'function') syncFsbSelectLabels();
  if (markDirty) markUnsavedChanges();
  return Promise.resolve({ ok: true, provider: id, source: 'agent' });
}

function setupPillPositionPicker() {
  const picker = document.getElementById('pillPositionPicker');
  const preference = globalThis.FsbPillPosition;
  if (!picker || !preference) return;
  const caption = picker.querySelector('output');
  const error = picker.querySelector('[role="alert"]');

  function render(position) {
    const radio = picker.querySelector(`input[value="${position}"]`);
    radio.checked = true;
    const label = radio.labels[0].querySelector('[data-i18n]');
    caption.setAttribute('data-i18n', label.getAttribute('data-i18n'));
    caption.textContent = label.textContent;
    error.hidden = true;
  }

  preference.subscribe(render);
  picker.addEventListener('change', async event => {
    const position = event.target.value;
    render(position);
    try {
      await preference.save(position);
    } catch (_error) {
      render(preference.current);
      error.hidden = false;
    }
  });
}

function setupEventListeners() {
  // Navigation
  elements.navItems.forEach(item => {
    item.addEventListener('click', () => switchSection(item.dataset.section));
  });
  
  // Theme mode segmented control (System/Dark/Light). Delegated click, same
  // shape as the consentDefaultModeToggle wiring below.
  if (elements.themeModeToggle) {
    elements.themeModeToggle.addEventListener('click', (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('.detail-btn[data-theme-mode]') : null;
      if (!btn) return;
      const mode = btn.dataset.themeMode;
      if (!mode) return;
      setThemePreference(mode);
      showToast(`${mode} theme`, 'info');
    });
  }

  // Form inputs change detection
  const formInputs = [
    elements.apiKey,
    elements.geminiApiKey,
    document.getElementById('openaiApiKey'),
    document.getElementById('anthropicApiKey'),
    document.getElementById('customApiKey'),
    document.getElementById('customEndpoint'),
    elements.maxIterations,
    elements.debugMode,
    elements.elementCacheSize,
    elements.animatedActionHighlights,
    // The two vault switches are not here: ui/vault-page.js saves them as
    // soon as they change, as Save waits for an AI provider.
    elements.sttProvider,
    elements.voiceInputEnabled,
    elements.voiceContinuous,
    elements.fsbMcpSessionRecordingEnabled,
    elements.fsbMcpSessionRetentionDays,
    elements.fsbPageRecordingEnabled
  ];

  formInputs.forEach(input => {
    if (input) {
      const eventType = input.type === 'checkbox' || input.type === 'radio' ? 'change' : 'input';
      input.addEventListener(eventType, () => markUnsavedChanges());
    }
  });

  // Max iterations slider with display update
  if (elements.maxIterationsSlider) {
    elements.maxIterationsSlider.addEventListener('input', (e) => {
      const value = e.target.value;
      if (elements.maxIterations) elements.maxIterations.value = value;
      if (elements.maxIterationsDisplay) elements.maxIterationsDisplay.textContent = value;
      markUnsavedChanges();
    });
  }

  // The enhanced select reports a pick with 'change', not 'input'.
  if (elements.sttProvider) {
    elements.sttProvider.addEventListener('change', () => {
      sttProviderPicked = true;
      markUnsavedChanges();
      void renderSttQuota();
    });
  }
  elements.voiceInputEnabled?.addEventListener('change', () => {
    askForVoiceModels();
    void renderVoiceMode();
  });

  // Element Cache Size preset dropdown
  if (elements.elementCacheSizePreset) {
    elements.elementCacheSizePreset.addEventListener('change', (e) => {
      const value = e.target.value;
      if (value === 'custom') {
        if (elements.elementCacheSizeCustomWrap) elements.elementCacheSizeCustomWrap.style.display = '';
        elements.elementCacheSizeCustom.focus();
      } else {
        if (elements.elementCacheSizeCustomWrap) elements.elementCacheSizeCustomWrap.style.display = 'none';
        elements.elementCacheSize.value = value;
        if (elements.elementCacheSizeDisplay) {
          elements.elementCacheSizeDisplay.textContent = value;
        }
      }
      markUnsavedChanges();
    });
  }

  // Element Cache Size custom input
  if (elements.elementCacheSizeCustom) {
    elements.elementCacheSizeCustom.addEventListener('input', (e) => {
      let value = parseInt(e.target.value);
      if (Number.isFinite(value)) {
        value = Math.max(10, Math.min(1000, value));
        elements.elementCacheSize.value = value;
        if (elements.elementCacheSizeDisplay) {
          elements.elementCacheSizeDisplay.textContent = value;
        }
      }
      markUnsavedChanges();
    });
  }

  // Phase 241 D-05 / POOL-05 / POOL-06: Agent Concurrency cap input + reset.
  // Real-time clamp: parseInt -> 1..64 integer; non-numeric -> recommended default.
  // Defense-in-depth layer 2 (HTML min/max is layer 1; SW setCap is layer 3).
  if (elements.fsbAgentCap) {
    elements.fsbAgentCap.addEventListener('input', (e) => {
      // Phase 243 Plan 04 / UI-03: toggle the inline validation hint based on
      // the RAW typed value (before clamp) so the user gets immediate feedback
      // when they enter 0, 65, or non-numeric input. The clamp below still
      // normalizes the persisted value (defense-in-depth layer 2).
      const rawValue = e.target.value;
      const validationEl = elements.fsbAgentCapValidation;
      if (validationEl && typeof isCapInputInvalid === 'function') {
        validationEl.style.display = isCapInputInvalid(rawValue) ? 'block' : 'none';
      }

      let raw = parseInt(rawValue, 10);
      raw = clampAgentCapValue(raw, fsbRecommendedAgentCap);
      if (e.target.value !== String(raw)) e.target.value = String(raw);
      if (elements.fsbAgentCapDisplay) {
        elements.fsbAgentCapDisplay.textContent = String(raw);
      }
      // Phase 243 Plan 04 / UI-03: refresh the counter so "X of M active"
      // tracks the in-progress (unsaved) cap value while the user types.
      if (typeof refreshActiveAgentCount === 'function') {
        refreshActiveAgentCount();
      }
      markUnsavedChanges();
    });
  }
  if (elements.fsbAgentCapReset) {
    elements.fsbAgentCapReset.addEventListener('click', () => {
      setAgentCapControlValue(fsbRecommendedAgentCap);
      // Phase 243 Plan 04 / UI-03: hide validation + refresh counter on reset.
      if (elements.fsbAgentCapValidation) {
        elements.fsbAgentCapValidation.style.display = 'none';
      }
      if (typeof refreshActiveAgentCount === 'function') {
        refreshActiveAgentCount();
      }
      markUnsavedChanges();
    });
  }

  // Trigger Concurrency cap input + reset. Mirrors Agent Concurrency while
  // keeping trigger storage/counter keys separate.
  if (elements.fsbTriggerCap) {
    elements.fsbTriggerCap.addEventListener('input', (e) => {
      const rawValue = e.target.value;
      const validationEl = elements.fsbTriggerCapValidation;
      if (validationEl && typeof isCapInputInvalid === 'function') {
        validationEl.style.display = isCapInputInvalid(rawValue) ? 'block' : 'none';
      }

      let raw = parseInt(rawValue, 10);
      if (!Number.isFinite(raw)) raw = 8;
      if (raw < 1) raw = 1;
      if (raw > 64) raw = 64;
      if (e.target.value !== String(raw)) e.target.value = String(raw);
      if (elements.fsbTriggerCapDisplay) {
        elements.fsbTriggerCapDisplay.textContent = String(raw);
      }
      if (typeof refreshActiveTriggerCount === 'function') {
        refreshActiveTriggerCount();
      }
      markUnsavedChanges();
    });
  }
  if (elements.fsbTriggerCapReset) {
    elements.fsbTriggerCapReset.addEventListener('click', () => {
      if (elements.fsbTriggerCap) {
        elements.fsbTriggerCap.value = '8';
        refreshStepper(elements.fsbTriggerCap);
      }
      if (elements.fsbTriggerCapDisplay) elements.fsbTriggerCapDisplay.textContent = '8';
      if (elements.fsbTriggerCapValidation) {
        elements.fsbTriggerCapValidation.style.display = 'none';
      }
      if (typeof refreshActiveTriggerCount === 'function') {
        refreshActiveTriggerCount();
      }
      markUnsavedChanges();
    });
  }

  // Phase 245 D-07: Action Change Reports toggle. Mirror the cap-toggle
  // pattern: change handler marks unsaved; saveSettings/loadSettings handle
  // persistence below.
  if (elements.fsbChangeReportsEnabled) {
    elements.fsbChangeReportsEnabled.addEventListener('change', () => {
      markUnsavedChanges();
    });
  }

  // Background rendering saves the moment it changes.
  if (elements.fsbBackgroundRenderingEnabled) {
    elements.fsbBackgroundRenderingEnabled.addEventListener('change', () => {
      chrome.storage.local.set({ fsbBackgroundRenderingEnabled: elements.fsbBackgroundRenderingEnabled.checked });
    });
  }

  // So does the toolbar icon's switch.
  if (elements.fsbIconOpensSearch) {
    elements.fsbIconOpensSearch.addEventListener('change', () => {
      chrome.storage.local.set({ fsbIconOpensSearch: elements.fsbIconOpensSearch.checked });
    });
  }

  // Phase 243 Plan 04 / UI-03: subscribe chrome.storage.onChanged so the
  // live current-active counter refreshes whenever the registry envelope
  // mutates (session/fsbAgentRegistry, written by Phase 237's write-through)
  // OR the cap value persists (local/fsbAgentCap, written by saveSettings).
  // Debounced 100ms (Pitfall 4) so bulk registry writes during ramp-up
  // collapse to a single counter refresh.
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged
      && typeof chrome.storage.onChanged.addListener === 'function') {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'session' && changes && changes.fsbAgentRegistry) {
        scheduleRefreshActiveAgentCount();
      } else if (area === 'local' && changes && changes.fsbAgentCap) {
        scheduleRefreshActiveAgentCount();
      } else if (area === 'session' && changes && changes.fsbTriggerRegistry) {
        scheduleRefreshActiveTriggerCount();
      } else if (area === 'local' && changes && changes.fsbTriggerCap) {
        scheduleRefreshActiveTriggerCount();
      } else if (area === 'local' && changes
          && (changes.fsbConsentPolicies || changes.fsbAuditLog || changes.fsbCapabilityObservation)) {
        // Phase 30 (GOV-07): re-render the Consent & Audit section when the
        // consent envelope or the audit ring changes (e.g. the gate appended an
        // outcome, or another control-panel tab edited a policy). Debounced.
        scheduleRenderConsentAudit();
      }
    });
  }

  // Phase 66.1 D-16: follow settings written outside this panel (the MCP
  // settings tool, another panel tab) and track the fields the user edits.
  if (globalThis.FSBSettingsSync && typeof globalThis.FSBSettingsSync.attach === 'function') globalThis.FSBSettingsSync.attach();

  // Phase 30 (GOV-07): Consent & Audit wiring. Consent/audit state lives in its
  // OWN stores (consent-policy-store.js, audit-log.js), NOT defaultSettings, so
  // these controls deliberately do NOT join the formInputs Save-bar array -- they
  // persist immediately on change. The per-origin rows + pending rows are cloned
  // by renderConsentAudit(); their controls are wired via event delegation so
  // dynamically-added rows are covered without re-binding.
  if (elements.auditExportBtn) {
    elements.auditExportBtn.addEventListener('click', exportAuditLog);
  }
  if (elements.auditClearBtn) {
    elements.auditClearBtn.addEventListener('click', clearAuditLog);
  }
  // Per-origin Off/Ask/Auto segmented control (delegated): write the mode to the
  // consent store for that exact origin only.
  if (elements.consentOriginList) {
    elements.consentOriginList.addEventListener('click', (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('.detail-btn[data-mode]') : null;
      if (!btn || btn.disabled) return;
      const row = btn.closest('.consent-origin-row');
      const origin = row && row.dataset ? row.dataset.origin : '';
      const mode = btn.dataset ? btn.dataset.mode : '';
      if (!origin || !mode) return;
      const store = (typeof globalThis !== 'undefined') ? globalThis.FsbConsentPolicyStore : null;
      if (store && typeof store.setOriginMode === 'function') {
        Promise.resolve(store.setOriginMode(origin, mode)).then(() => {
          scheduleRenderConsentAudit();
        });
      }
    });
    // Per-origin elevated mutating opt-in (delegated change).
    elements.consentOriginList.addEventListener('change', (e) => {
      const input = e.target;
      if (input?.classList.contains('consent-observation-input')) {
        const origin = input.closest('.consent-origin-row')?.dataset.origin;
        if (!origin) return;
        input.disabled = true;
        chrome.runtime.sendMessage({ action: 'setCapabilityObservation', origin, enabled: input.checked })
          .catch(() => null)
          .finally(() => {
            input.disabled = false;
            scheduleRenderConsentAudit();
          });
        return;
      }
      if (!input || !input.classList || !input.classList.contains('consent-mutating-input')) return;
      const row = input.closest('.consent-origin-row');
      const origin = row && row.dataset ? row.dataset.origin : '';
      if (!origin) return;
      const store = (typeof globalThis !== 'undefined') ? globalThis.FsbConsentPolicyStore : null;
      if (store && typeof store.setOriginMutating === 'function') {
        Promise.resolve(store.setOriginMutating(origin, !!input.checked)).then(() => {
          scheduleRenderConsentAudit();
        });
      }
    });
  }
  // Global "Default for new sites" segmented control (delegated): writes the
  // global defaultMode to the consent store, then re-renders so per-origin
  // effective modes update. Uses data-default-mode (distinct from the per-origin
  // data-mode handler above).
  if (elements.consentDefaultModeToggle) {
    elements.consentDefaultModeToggle.addEventListener('click', (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('.detail-btn[data-default-mode]') : null;
      if (!btn || btn.disabled) return;
      const mode = btn.dataset ? btn.dataset.defaultMode : '';
      if (!mode) return;
      const store = (typeof globalThis !== 'undefined') ? globalThis.FsbConsentPolicyStore : null;
      if (store && typeof store.setDefaultMode === 'function') {
        Promise.resolve(store.setDefaultMode(mode)).then(() => {
          scheduleRenderConsentAudit();
        });
      }
    });
  }
  // Pending Grant / Deny (delegated): Grant writes consent for that exact
  // origin/scope only (T-30-16); Deny removes the row without granting.
  if (elements.pendingRequestList) {
    elements.pendingRequestList.addEventListener('click', (e) => {
      const target = e.target && e.target.closest ? e.target.closest('button') : null;
      if (!target) return;
      const row = target.closest('.pending-request-row');
      if (!row) return;
      if (target.classList.contains('pending-grant-btn')) {
        grantPendingRequest(row);
      } else if (target.classList.contains('pending-deny-btn')) {
        denyPendingRequest(row);
      }
    });
  }

  // Model provider change
  if (elements.modelProvider) {
    elements.modelProvider.addEventListener('change', (e) => {
      const provider = e.target.value;
      const helper = getProviderPanelHelper();
      const kind = helper && helper.isAgentProvider(provider) ? 'agent' : 'api';
      setProviderSelection(kind, provider);
    });
  }

  // API-key inputs and the LM Studio base URL trigger debounced discovery for
  // the selected provider. Scheduling immediately invalidates the old request
  // and clears its models before the debounce window begins.
  (function wireDiscoveryKeyInputs() {
    const ui = (typeof globalThis !== 'undefined') ? globalThis.FSBDiscoveryUI : null;
    if (!ui) return;
    Object.keys(ui.IN_SCOPE_PROVIDERS).forEach((provider) => {
      const inputId = ui.IN_SCOPE_PROVIDERS[provider];
      const input = document.getElementById(inputId);
      if (!input) return;
      input.addEventListener('input', () => {
        if (elements.modelProvider && elements.modelProvider.value !== provider) return;
        ui.scheduleDiscoveryFromKeyChange(provider);
      });
    });
  })();

  // Refresh always performs live discovery for hosted API providers.
  const refreshBtn = document.getElementById('refreshModelsBtn');
  if (refreshBtn) {
    refreshBtn.addEventListener('click', () => {
      const provider = elements.modelProvider?.value;
      const ui = (typeof globalThis !== 'undefined') ? globalThis.FSBDiscoveryUI : null;
      if (!ui || !ui.IN_SCOPE_PROVIDERS[provider]) {
        // Out-of-scope providers — fall through to legacy refresh path.
        if (provider) updateModelOptions(provider);
        return;
      }
      ui.runDiscovery(provider, { previousSelection: elements.modelName?.value });
    });
  }

  // Unified model combobox: a searchable dropdown rendered over the (now
  // hidden) #modelName select. It owns search/filter + selection, while the
  // native select stays the value source of truth that discovery and the
  // legacy provider flows keep writing into.
  if (typeof globalThis !== 'undefined' && globalThis.FSBModelCombobox) {
    globalThis.FSBModelCombobox.init();
  }
  
  // Model name change
  if (elements.modelName) {
    elements.modelName.addEventListener('change', (e) => {
      const ui = (typeof globalThis !== 'undefined') ? globalThis.FSBDiscoveryUI : null;
      if (ui && typeof ui.handleSelectionChange === 'function') {
        ui.handleSelectionChange(providerPanelState.modelProvider, e.target.value);
      }
      markUnsavedChanges();
    });
  }
  
  // Password visibility toggles
  if (elements.toggleApiKey) {
    elements.toggleApiKey.addEventListener('click', () => togglePasswordVisibility('apiKey'));
  }
  
  const toggleGeminiApiKey = document.getElementById('toggleGeminiApiKey');
  if (toggleGeminiApiKey) {
    toggleGeminiApiKey.addEventListener('click', () => togglePasswordVisibility('geminiApiKey'));
  }
  
  const toggleOpenaiApiKey = document.getElementById('toggleOpenaiApiKey');
  if (toggleOpenaiApiKey) {
    toggleOpenaiApiKey.addEventListener('click', () => togglePasswordVisibility('openaiApiKey'));
  }
  
  const toggleAnthropicApiKey = document.getElementById('toggleAnthropicApiKey');
  if (toggleAnthropicApiKey) {
    toggleAnthropicApiKey.addEventListener('click', () => togglePasswordVisibility('anthropicApiKey'));
  }
  
  const toggleCustomApiKey = document.getElementById('toggleCustomApiKey');
  if (toggleCustomApiKey) {
    toggleCustomApiKey.addEventListener('click', () => togglePasswordVisibility('customApiKey'));
  }

  const toggleOpenrouterApiKey = document.getElementById('toggleOpenrouterApiKey');
  if (toggleOpenrouterApiKey) {
    toggleOpenrouterApiKey.addEventListener('click', () => togglePasswordVisibility('openrouterApiKey'));
  }
  initOpenRouterSignIn();

  // Discovery for this input is wired through FSBDiscoveryUI above. Keep the
  // settings dirty-state behavior separate from that cancellable async path.
  const lmstudioBaseUrl = document.getElementById('lmstudioBaseUrl');
  if (lmstudioBaseUrl) {
    lmstudioBaseUrl.addEventListener('input', () => {
      markUnsavedChanges();
    });
  }

  // API test
  if (elements.fullApiTest) {
    elements.fullApiTest.addEventListener('click', runFullApiTest);
  }
  if (elements.connectGrokBuildBtn) {
    elements.connectGrokBuildBtn.addEventListener('click', () => {
      void beginGrokBuildAuth();
    });
  }
  if (elements.disconnectGrokBuildBtn) {
    elements.disconnectGrokBuildBtn.addEventListener('click', () => {
      void disconnectGrokBuildAuth();
    });
  }
  if (chrome.runtime && chrome.runtime.onMessage && chrome.runtime.onMessage.addListener) {
    chrome.runtime.onMessage.addListener((message) => {
      applyGrokBuildAuthProgress(message);
    });
  }

  // Save bar
  if (elements.saveBtn) {
    elements.saveBtn.addEventListener('click', saveSettings);
  }
  
  if (elements.discardBtn) {
    elements.discardBtn.addEventListener('click', discardChanges);
  }
  
  // Logs controls
  if (elements.clearLogs) {
    elements.clearLogs.addEventListener('click', clearLogs);
  }
  
  if (elements.exportLogs) {
    elements.exportLogs.addEventListener('click', exportLogs);
  }
  
  if (elements.logLevel) {
    elements.logLevel.addEventListener('change', filterLogs);
  }
  
  // Chart time range selector
  const chartTimeRange = document.getElementById('chartTimeRange');
  if (chartTimeRange) {
    chartTimeRange.addEventListener('change', (e) => {
      if (analytics) {
        const timeRange = e.target.value;
        dashboardState.analyticsRange = timeRange;
        analytics.updateChart(timeRange);
        analytics.updateDashboardWithTimeRange(timeRange);
        loadDashboardCostBreakdown();
      }
    });
  }
  
  // Debug controls
  const testTrackingBtn = document.getElementById('testTrackingBtn');
  const viewStorageBtn = document.getElementById('viewStorageBtn');
  const clearDataBtn = document.getElementById('clearDataBtn');
  const exportDataBtn = document.getElementById('exportDataBtn');
  
  if (testTrackingBtn) {
    testTrackingBtn.addEventListener('click', testTokenTracking);
  }
  
  if (viewStorageBtn) {
    viewStorageBtn.addEventListener('click', viewStorageData);
  }
  
  if (clearDataBtn) {
    clearDataBtn.addEventListener('click', clearAnalyticsData);
  }
  
  if (exportDataBtn) {
    exportDataBtn.addEventListener('click', exportAnalyticsData);
  }
  
  // Keyboard shortcuts
  document.addEventListener('keydown', handleKeyboardShortcuts);
  
  // Window beforeunload
  window.addEventListener('beforeunload', (e) => {
    if (dashboardState.changedByUser) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
  
  // Memory auto-refresh on storage changes
  let _memoryRefreshTimer = null;
  let _memoryRefreshInProgress = false;
  chrome.storage.onChanged.addListener((changes, namespace) => {
    if (namespace === 'local') {
      if (changes.fsbUsageData || changes.fsbCurrentModel) analyticsChanged();

      // The worker stores each answer about the free trial, after a task too.
      const trialChanged = !!globalThis.FsbTrial && !!changes[FsbTrial.KEYS.state];
      if (trialChanged) renderFsbTrial().catch(() => {});

      if (changes.voiceInputEnabled || changes.openrouterApiKey || changes[globalThis.FsbVoiceModels?.STORAGE_KEY] || trialChanged) {
        void renderVoiceMode();
      }
      // The trial does the mic's work where no key of the user's can.
      if (trialChanged || changes.openrouterApiKey || changes.openaiApiKey || changes[globalThis.FsbVoiceModels?.STORAGE_KEY]) {
        void renderSttQuota();
      }

      // Auto-refresh Memory tab when fsb_memories changes
      if (changes.fsb_memories) {
        // Only refresh if memory section is currently visible
        if (dashboardState.currentSection !== 'memory') return;

        // Prevent refresh loops: skip if a refresh is already in progress
        if (_memoryRefreshInProgress) return;

        clearTimeout(_memoryRefreshTimer);
        _memoryRefreshTimer = setTimeout(async () => {
          _memoryRefreshInProgress = true;
          try {
            await _smartMemoryRefresh();
          } finally {
            _memoryRefreshInProgress = false;
          }
        }, 1000); // 1 second debounce to batch rapid updates
      }
    }
  });
}

// Wires every minus/value/plus numeric stepper (.fsb-stepper) on the page.
// Each wrapper's data-min/data-max/data-step drive clamping; committing a
// value dispatches a real bubbling 'input' event on the inner
// .fsb-stepper__input so it flows through that field's own pre-existing
// per-field listener exactly as native typing/dragging did before -- this
// function never touches per-field save/validation logic directly.
// Disables a stepper's -/+ buttons exactly at its data-min/data-max. Standalone
// (not nested in initFsbSteppers()) so external code that sets a stepper's
// value directly -- e.g. the Agent/Trigger Cap reset buttons -- can re-sync
// the disabled state after bypassing nudge()/apply().
function refreshStepper(input) {
  const box = input.closest('.fsb-stepper');
  if (!box) return;
  const min = parseFloat(box.getAttribute('data-min'));
  const max = parseFloat(box.getAttribute('data-max'));
  const n = parseFloat(input.value);
  const dec = box.querySelector('.fsb-stepper__btn--dec');
  const inc = box.querySelector('.fsb-stepper__btn--inc');
  if (dec) dec.disabled = !Number.isNaN(n) && !Number.isNaN(min) && n <= min;
  if (inc) inc.disabled = !Number.isNaN(n) && !Number.isNaN(max) && n >= max;
}

function initFsbSteppers() {
  document.querySelectorAll('.fsb-stepper').forEach((box) => {
    const input = box.querySelector('.fsb-stepper__input');
    if (!input) return;
    const decBtn = box.querySelector('.fsb-stepper__btn--dec');
    const incBtn = box.querySelector('.fsb-stepper__btn--inc');
    let min = parseFloat(box.getAttribute('data-min')); if (Number.isNaN(min)) min = -Infinity;
    let max = parseFloat(box.getAttribute('data-max')); if (Number.isNaN(max)) max = Infinity;
    const step = parseFloat(box.getAttribute('data-step')) || 1;
    let holdTimeout = null, holdInterval = null;

    function clamp(v) {
      if (Number.isNaN(v)) v = (min === -Infinity ? 0 : min);
      return Math.min(max, Math.max(min, v));
    }
    function apply(v) {
      input.value = String(clamp(v));
      refreshStepper(input);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    function stop() {
      clearTimeout(holdTimeout); clearInterval(holdInterval);
      holdTimeout = null; holdInterval = null;
    }
    function nudge(dir) {
      let n = parseFloat(input.value); if (Number.isNaN(n)) n = (min === -Infinity ? 0 : min);
      const next = clamp(n + dir * step);
      apply(next);
      if (next === n) stop();
    }
    function press(dir) {
      return (e) => {
        if (e.type === 'mousedown' && e.button !== 0) return;
        e.preventDefault();
        nudge(dir);
        stop();
        holdTimeout = setTimeout(() => {
          holdInterval = setInterval(() => { nudge(dir); }, 90);
        }, 420);
      };
    }
    function key(dir) {
      return (e) => {
        if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') { e.preventDefault(); nudge(dir); }
      };
    }

    if (decBtn) {
      decBtn.addEventListener('mousedown', press(-1));
      decBtn.addEventListener('touchstart', press(-1), { passive: false });
      decBtn.addEventListener('keydown', key(-1));
    }
    if (incBtn) {
      incBtn.addEventListener('mousedown', press(1));
      incBtn.addEventListener('touchstart', press(1), { passive: false });
      incBtn.addEventListener('keydown', key(1));
    }
    [decBtn, incBtn].forEach((b) => {
      if (!b) return;
      ['mouseup', 'mouseleave', 'touchend', 'touchcancel'].forEach((ev) => b.addEventListener(ev, stop));
    });

    // ArrowUp/ArrowDown on the input itself, digit-only filtering on every
    // keystroke, and clamp-on-blur (not every keystroke, so the user can
    // freely pass through intermediate values like "5" on the way to "50").
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowUp') { e.preventDefault(); nudge(1); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); nudge(-1); }
    });
    input.addEventListener('input', () => {
      const v = input.value.replace(/[^0-9]/g, '');
      if (v !== input.value) input.value = v;
      refreshStepper(input);
    });
    input.addEventListener('blur', () => {
      const n = parseFloat(input.value);
      if (input.value === '' || n !== clamp(n)) {
        apply(Number.isNaN(n) ? (min === -Infinity ? 0 : min) : n);
      } else {
        refreshStepper(input);
      }
    });

    refreshStepper(input);
  });
}

// Magnetic-dock hover for the sidebar rail: the item under the cursor expands
// fully, immediate neighbors partially expand, falling off with a Gaussian
// curve. Inline styles are written with 'important' so they reliably win over
// the resting :hover CSS while active, and are cleared on mouseleave so CSS
// regains control of the (already-correct) resting/simple-hover states.
function initSidebarProximity() {
  const nav = document.querySelector('.sidebar-nav');
  if (!nav) return;
  const items = Array.prototype.slice.call(document.querySelectorAll('.nav-item'));
  if (!items.length) return;

  // Wrap each label's own content so the text can fade on a stricter
  // threshold than the pill it lives in (only the truly-hovered item should
  // ever reveal readable text).
  items.forEach((it) => {
    const sp = it.querySelector('span');
    if (!sp || sp.querySelector('.nav-label')) return;
    const lab = document.createElement('span');
    lab.className = 'nav-label';
    // apply() skips keyed nodes that hold child markup, so the locale key
    // moves with the text onto the new leaf.
    const key = sp.getAttribute('data-i18n');
    if (key) {
      lab.setAttribute('data-i18n', key);
      sp.removeAttribute('data-i18n');
    }
    while (sp.firstChild) { lab.appendChild(sp.firstChild); }
    sp.appendChild(lab);
  });

  const COMPACT = 56, FULL = 232, SIGMA = 42, STEEP = 5;
  let centers = [];
  let raf = null;
  let curY = null;

  function measure() {
    centers = items.map((it) => {
      const r = it.getBoundingClientRect();
      return { c: r.top + r.height / 2, top: r.top, bottom: r.bottom };
    });
  }

  function render() {
    raf = null;
    if (curY == null) return;
    measure();
    let hi = -1;
    for (let k = 0; k < centers.length; k++) {
      if (curY >= centers[k].top && curY <= centers[k].bottom) { hi = k; break; }
    }
    items.forEach((it, i) => {
      const d = Math.abs(curY - centers[i].c);
      let f = Math.exp(-(d * d) / (2 * SIGMA * SIGMA));
      if (i === hi) f = 1;
      const w = COMPACT + Math.pow(f, STEEP) * (FULL - COMPACT);
      const sp = it.querySelector('span');
      const lab = sp && sp.querySelector('.nav-label');
      if (sp) {
        sp.style.setProperty('width', w.toFixed(1) + 'px', 'important');
        sp.style.setProperty('opacity', (i === hi ? 1 : Math.min(1, f * 1.55)).toFixed(3), 'important');
      }
      if (lab) {
        const lo = (i === hi) ? 1 : Math.max(0, (f - 0.86) / 0.14);
        lab.style.setProperty('opacity', Math.min(1, lo).toFixed(3), 'important');
      }
      it.style.setProperty('z-index', String(100 + Math.round(f * 100)), 'important');
    });
  }

  nav.addEventListener('mouseenter', measure);
  nav.addEventListener('mousemove', (e) => {
    if (!centers.length) measure();
    curY = e.clientY;
    if (raf == null) raf = requestAnimationFrame(render);
  });
  window.addEventListener('resize', () => { centers = []; });
  nav.addEventListener('mouseleave', () => {
    curY = null;
    if (raf) { cancelAnimationFrame(raf); raf = null; }
    items.forEach((it) => {
      const sp = it.querySelector('span');
      const lab = sp && sp.querySelector('.nav-label');
      if (sp) { sp.style.removeProperty('width'); sp.style.removeProperty('opacity'); }
      if (lab) lab.style.removeProperty('opacity');
      it.style.removeProperty('z-index');
    });
  });
}

// Guards the single document-level "close on outside click" listener below so
// it's attached at most once, no matter how many times initFsbSelects() runs.
let _fsbSelectOutsideClickBound = false;

// Progressively enhances every native <select class="form-select">/
// .chart-select> into a custom .fsb-select dropdown (styled button + custom
// listbox). The native <select> stays in the DOM, hidden, as the source of
// truth -- picking a custom option sets its .value and redispatches a real
// 'change' event, so every existing change-listener elsewhere keeps working
// untouched. modelName is excluded (it's the model-combobox's own hidden
// native select).
// After loadSettings' async storage callback assigns `.value` on the underlying
// native <select>s, call this to bring the wrapped custom-select labels back
// into sync. Uses each select's already-attached `sync()` (stashed on the DOM
// via `sel._fsbSyncLabel`), so no new listeners fire -- the alternative,
// dispatching a synthetic `change` event, would also trigger the app-level
// change handler at line ~607 which calls `markUnsavedChanges()`, incorrectly
// dirtying the settings form on page load.
function syncFsbSelectLabels() {
  document.querySelectorAll('.form-select[data-enh="1"], .chart-select[data-enh="1"]').forEach((sel) => {
    if (typeof sel._fsbSyncLabel === 'function') sel._fsbSyncLabel();
  });
}

// True when the custom menu lists the native options' values in order.
function fsbSelectMenuMatches(sel, menu) {
  if (menu.children.length !== sel.options.length) return false;
  return Array.prototype.every.call(sel.options, (o, i) => menu.children[i].getAttribute('data-value') === o.value);
}

// Re-copies each native option's text into its custom menu item, matched by
// value, then re-syncs the button label. The locale translates only the hidden
// native <option>s, so the widget needs this after boot and on language change.
// A select whose options were added after initFsbSelects() (the language
// picker fills its own once the locale has booted) gets its menu rebuilt.
function refreshFsbSelectOptions() {
  document.querySelectorAll('.form-select[data-enh="1"], .chart-select[data-enh="1"]').forEach((sel) => {
    const menu = sel.parentNode && sel.parentNode.querySelector('.fsb-select__menu');
    if (!menu) return;
    if (!fsbSelectMenuMatches(sel, menu) && typeof sel._fsbRebuildMenu === 'function') {
      sel._fsbRebuildMenu();
    } else {
      const labels = {};
      Array.prototype.forEach.call(sel.options, (o) => { labels[o.value] = o.textContent; });
      Array.prototype.forEach.call(menu.children, (li) => {
        const value = li.getAttribute('data-value');
        if (Object.prototype.hasOwnProperty.call(labels, value)) li.textContent = labels[value];
      });
    }
    if (typeof sel._fsbSyncLabel === 'function') sel._fsbSyncLabel();
  });
  // Locale callbacks registered after this one can still set a select's value
  // (the language picker follows a change made on another page), so the
  // labels are synced again once every callback has run.
  Promise.resolve().then(syncFsbSelectLabels);
}

// One custom menu item for a native <option>.
function buildFsbSelectItem(o, pick) {
  const li = document.createElement('li');
  li.className = 'fsb-select__opt';
  li.setAttribute('role', 'option');
  li.textContent = o.textContent;
  li.setAttribute('data-value', o.value);
  if (o.disabled) li.classList.add('is-disabled');
  if (o.selected) li.classList.add('is-selected');
  li.setAttribute('aria-selected', String(o.selected));
  li.addEventListener('click', () => { if (o.disabled) return; pick(o.value); });
  return li;
}

function setFsbSelectCardOpen(wrap, open) {
  const card = typeof wrap.closest === 'function' ? wrap.closest('.settings-card') : null;
  if (card) card.classList.toggle('settings-card--select-open', open);
}

function closeFsbSelect(wrap) {
  const menu = wrap.querySelector('.fsb-select__menu'); if (menu) menu.hidden = true;
  const btn = wrap.querySelector('.fsb-select__btn'); if (btn) { btn.classList.remove('is-open'); btn.setAttribute('aria-expanded', 'false'); }
  const chev = wrap.querySelector('.fsb-select__chev');
  if (chev) { chev.classList.add('fa-chevron-down'); chev.classList.remove('fa-chevron-up'); }
  setFsbSelectCardOpen(wrap, false);
}

function initFsbSelects() {
  document.querySelectorAll('.form-select, .chart-select').forEach((sel, index) => {
    if (sel.getAttribute('data-enh') === '1'
        || sel.classList.contains('model-combobox__native')) return;
    sel.setAttribute('data-enh', '1');
    sel.style.display = 'none';

    const small = sel.classList.contains('small') || sel.classList.contains('chart-select');
    const wrap = document.createElement('div');
    wrap.className = 'fsb-select' + (small ? ' fsb-select--sm' : '');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'fsb-select__btn';
    btn.setAttribute('aria-haspopup', 'listbox');
    btn.setAttribute('aria-expanded', 'false');
    const lbl = document.createElement('span');
    lbl.className = 'fsb-select__label';
    const chev = document.createElement('i');
    chev.className = 'fas fa-chevron-down fsb-select__chev';
    btn.appendChild(lbl);
    btn.appendChild(chev);
    const menu = document.createElement('ul');
    menu.className = 'fsb-select__menu';
    menu.setAttribute('role', 'listbox');
    menu.setAttribute('tabindex', '-1');
    menu.hidden = true;

    // The native select is out of sight, so its label and its description go to the button.
    const id = sel.id || 'fsbSelect' + index;
    menu.id = id + 'Menu';
    const label = sel.id ? document.querySelector('label[for="' + sel.id + '"]') : null;
    if (label) {
      label.id = label.id || id + 'Label';
      lbl.id = id + 'Value';
      btn.setAttribute('aria-labelledby', label.id + ' ' + lbl.id);
      menu.setAttribute('aria-labelledby', label.id);
    }
    if (sel.getAttribute('aria-describedby')) btn.setAttribute('aria-describedby', sel.getAttribute('aria-describedby'));

    function setOpen(open) {
      menu.hidden = !open;
      btn.classList.toggle('is-open', open);
      btn.setAttribute('aria-expanded', String(open));
      chev.classList.toggle('fa-chevron-up', open);
      chev.classList.toggle('fa-chevron-down', !open);
      setFsbSelectCardOpen(wrap, open);
    }
    // The option the arrow keys are on while the menu is open, and has the focus.
    let at = 0;
    function point(to, step) {
      const items = Array.prototype.slice.call(menu.children);
      while (items[to] && items[to].classList.contains('is-disabled')) to += step;
      if (!items[to]) return;
      at = to;
      items.forEach((li, i) => { li.classList.toggle('is-active', i === to); });
      menu.setAttribute('aria-activedescendant', items[to].id);
      if (typeof items[to].scrollIntoView === 'function') items[to].scrollIntoView({ block: 'nearest' });
    }
    function enterMenu() {
      point(Math.max(0, Array.prototype.findIndex.call(menu.children, (li) => li.classList.contains('is-selected'))), 1);
      menu.focus();
    }
    function closeMenu() {
      setOpen(false);
      btn.focus();
    }
    function sync() {
      const v = sel.value;
      Array.prototype.slice.call(menu.children).forEach((li) => {
        const selected = li.getAttribute('data-value') === v;
        li.classList.toggle('is-selected', selected);
        li.setAttribute('aria-selected', String(selected));
      });
      const sl = menu.querySelector('.is-selected');
      if (sl) lbl.textContent = sl.textContent;
    }
    // Stash sync() on the native <select> DOM node so an external caller
    // (see syncFsbSelectLabels above) can re-run label reconciliation after
    // an async `.value =` assignment without dispatching a `change` event.
    sel._fsbSyncLabel = sync;
    function pick(val) {
      sel.value = val;
      sync();
      closeMenu();
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }

    function fillMenu() {
      menu.textContent = '';
      lbl.textContent = '';
      Array.prototype.slice.call(sel.options).forEach((o) => {
        menu.appendChild(buildFsbSelectItem(o, pick)).id = menu.id + menu.children.length;
        if (o.selected) lbl.textContent = o.textContent;
      });
      if (!lbl.textContent && sel.options[0]) lbl.textContent = sel.options[0].textContent;
    }
    // Stashed like sync() so refreshFsbSelectOptions() can rebuild the menu
    // when options are added after this runs.
    sel._fsbRebuildMenu = fillMenu;
    fillMenu();

    sel.parentNode.insertBefore(wrap, sel);
    wrap.appendChild(btn);
    wrap.appendChild(menu);
    wrap.appendChild(sel);

    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = menu.hidden;
      document.querySelectorAll('.fsb-select').forEach((w) => {
        if (w !== wrap) closeFsbSelect(w);
      });
      setOpen(willOpen);
      if (willOpen) enterMenu();
    });
    btn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); enterMenu(); }
      else if (e.key === 'Escape' && !menu.hidden) { e.stopPropagation(); setOpen(false); }
    });
    menu.addEventListener('keydown', (e) => {
      const last = menu.children.length - 1;
      if (e.key === 'Tab') { closeMenu(); return; }   // and on from the button
      if (e.key === 'ArrowDown') point(at + 1, 1);
      else if (e.key === 'ArrowUp') point(at - 1, -1);
      else if (e.key === 'Home') point(0, 1);
      else if (e.key === 'End') point(last, -1);
      // It closes the list and nothing else: further up it discards what is not saved.
      else if (e.key === 'Escape') { e.stopPropagation(); closeMenu(); }
      else if (e.key === 'Enter' || e.key === ' ') menu.children[at]?.click();
      else return;
      e.preventDefault();
    });
    sel.addEventListener('change', sync);
  });

  if (!_fsbSelectOutsideClickBound) {
    _fsbSelectOutsideClickBound = true;
    document.addEventListener('click', (e) => {
      document.querySelectorAll('.fsb-select').forEach((w) => {
        if (!w.contains(e.target)) closeFsbSelect(w);
      });
    });
  }
}

// Sections this build does not offer (configureMcpOnlySettings); links to them
// open the Dashboard.
const hiddenSections = new Set();

// The usage list changed (utils/mcp-metrics-recorder.js). A run at work writes a
// row every few seconds, or faster: the first one sets the timer and the others
// wait for it with it. Started anew with each row, it never ran out before the
// run was over. In another section the figures wait until they are shown.
const ANALYTICS_REFRESH_MS = 2000;
let analyticsRefreshTimer = null;

function analyticsChanged() {
  if (dashboardState.currentSection !== 'dashboard') {
    dashboardState.analyticsNeedsRefresh = true;
    return;
  }
  if (analyticsRefreshTimer) return;
  analyticsRefreshTimer = setTimeout(() => {
    analyticsRefreshTimer = null;
    void refreshAnalyticsDashboard();
  }, ANALYTICS_REFRESH_MS);
}

// Reads the list again and shows it, for the time range the user picked.
async function refreshAnalyticsDashboard() {
  if (!analytics) return;
  await analytics.initPromise;
  await analytics.loadStoredData();
  if (dashboardState.analyticsRange) analytics.updateDashboardWithTimeRange(dashboardState.analyticsRange);
  else analytics.updateDashboard();
  loadDashboardCostBreakdown();
  if (analytics.chart) analytics.updateChart(document.getElementById('chartTimeRange')?.value || '24h');
}

function normalizeSectionId(sectionId) {
  // Passwords and Payments became one Vault page; old links still land there.
  if (sectionId === 'passwords' || sectionId === 'payments') return 'vault';
  const id = sectionId === 'providers' ? 'api-config' : sectionId;
  return hiddenSections.has(id) ? 'dashboard' : id;
}

function switchSection(sectionId) {
  sectionId = normalizeSectionId(sectionId);

  // Update navigation. Your voice is a page of Advanced Settings.
  const navSection = sectionId === 'your-voice' ? 'advanced' : sectionId;
  elements.navItems.forEach(item => {
    item.classList.toggle('active', item.dataset.section === navSection);
  });
  
  // Update content sections. Consent & Audit is merged under Advanced Settings:
  // when 'advanced' is active, #consent-audit is shown alongside #advanced.
  elements.contentSections.forEach(section => {
    const active = section.id === sectionId
      || (sectionId === 'advanced' && section.id === 'consent-audit');
    section.classList.toggle('active', active);
  });

  // All sections share one scroller, which would keep the last one's position.
  const scroller = document.querySelector('.dashboard-content');
  if (scroller) scroller.scrollTop = 0;

  dashboardState.currentSection = sectionId;
  if (sectionId === 'dashboard' && dashboardState.analyticsNeedsRefresh) {
    dashboardState.analyticsNeedsRefresh = false;
    void refreshAnalyticsDashboard();
  }
  // Sessions and memories may have been deleted in Memory meanwhile.
  if (sectionId === 'dashboard') void renderMemoryStorage();
  if (sectionId === 'memory' && !document.querySelector('#sessionList .session-item.expanded')) {
    loadSessionList();
  }

  // Render the merged Consent & Audit cards when entering Advanced Settings (they
  // read the consent envelope + audit ring + classify on demand). The stale
  // '#consent-audit' hash also renders for back-compat.
  if (sectionId === 'advanced' || sectionId === 'consent-audit') {
    renderConsentAudit();
  }

  // The free trial's numbers are asked for again as its section opens.
  if (sectionId === 'api-config' && providerPanelState.providerKind === 'api'
      && isFsbTrialProvider(providerPanelState.modelProvider)) {
    refreshFsbTrial().catch(() => {});
  }

  // Update URL hash without scrolling
  history.replaceState(null, null, `#${sectionId}`);
  globalThis.fsbYourVoice?.entered(sectionId);
}

function initializeSections() {
  // Check URL hash for initial section
  const hash = normalizeSectionId(window.location.hash.slice(1));
  if (hash && document.getElementById(hash)) {
    switchSection(hash);
  }
  // A card of the bar that names a section leads to a panel that is open already.
  window.addEventListener('hashchange', () => {
    const section = normalizeSectionId(window.location.hash.slice(1));
    if (document.getElementById(section)?.classList.contains('content-section')) switchSection(section);
  });
}

// Update model options based on provider
function updateModelOptions(provider) {
  const modelSelect = elements.modelName;
  if (!modelSelect) return;
  const previousSelection = modelSelect.value;
  
  // Clear existing options
  modelSelect.innerHTML = '';
  
  // LM Studio discovery is owned by FSBDiscoveryUI so selection preservation,
  // cancellation, filtering, and loading state stay identical across every
  // entry point.
  if (provider === 'lmstudio') {
    const ui = (typeof globalThis !== 'undefined') ? globalThis.FSBDiscoveryUI : null;
    return ui && typeof ui.runDiscovery === 'function'
      ? ui.runDiscovery('lmstudio', { previousSelection: previousSelection })
      : Promise.resolve({ ok: false, reason: 'discovery-unavailable', provider: 'lmstudio' });
  }

  // Add options for selected provider
  const models = availableModels[provider] || [];
  models.forEach(model => {
    const option = document.createElement('option');
    option.value = model.id;
    option.textContent = model.name;
    modelSelect.appendChild(option);
  });

  // Update description when model changes
  modelSelect.addEventListener('change', (e) => {
    const selectedModel = models.find(m => m.id === e.target.value);
    if (selectedModel) {
      updateModelDescription(selectedModel.description);
    }
  });

  // Update initial description
  if (models.length > 0) {
    updateModelDescription(models[0].description);
  }
}

// Update model description
function updateModelDescription(description) {
  const descElement = document.getElementById('modelDescription');
  if (descElement) {
    descElement.textContent = description || 'Select the AI model to use';
  }
}

// Update API key visibility based on provider
function updateApiKeyVisibility(provider) {
  // Get all API key groups
  const apiKeyGroups = {
    fsb: document.getElementById('fsbTrialGroup'),
    xai: document.getElementById('xaiApiKeyGroup'),
    gemini: document.getElementById('geminiApiKeyGroup'),
    openai: document.getElementById('openaiApiKeyGroup'),
    anthropic: document.getElementById('anthropicApiKeyGroup'),
    custom: document.getElementById('customApiGroup'),
    openrouter: document.getElementById('openrouterApiKeyGroup'),
    lmstudio: document.getElementById('lmstudioServerGroup')
  };

  // Hide all groups first
  Object.values(apiKeyGroups).forEach(group => {
    if (group) group.style.display = 'none';
  });

  // Show the selected provider's group
  if (apiKeyGroups[provider]) {
    apiKeyGroups[provider].style.display = 'block';
  }
  // The trial's block shows how the trial stands, so it asks as it comes up.
  if (isFsbTrialProvider(provider)) refreshFsbTrial().catch(() => {});
}

function stageLatentApiModel(modelName) {
  if (!elements.modelName || !modelName) return;
  elements.modelName.value = modelName;
  if (elements.modelName.value === modelName) return;

  // #modelName starts empty. When an agent is active we intentionally skip
  // API discovery, so retain the saved API model as a hidden placeholder until
  // the user switches back and the normal provider path repopulates the list.
  const option = document.createElement('option');
  option.value = modelName;
  option.textContent = modelName;
  elements.modelName.appendChild(option);
  elements.modelName.value = modelName;
}

// ---- The FSB free trial (utils/fsb-trial.js) ---------------------------------
// The block under the provider list while the trial is the provider. Its
// numbers are the server's: the worker stores each answer as fsbTrialState, and
// this page asks again as the block comes up. Only the worker makes a trial ID;
// this page sends the stored one, or none, which reads as a trial not yet
// begun. Where the built-in autopilot is off the page asks nothing.
const FSB_TRIAL_ASK_EVERY_MS = 60 * 1000;
let fsbTrialAskedAt = 0;
let fsbTrialAsking = null;

// The language the page is shown in, for percentages.
function fsbTrialLanguage() {
  return (document.documentElement && document.documentElement.lang) || 'en';
}

// What is left of the trial, as a percentage. No amount of money is shown.
function fsbTrialPercent(view) {
  try {
    return new Intl.NumberFormat(fsbTrialLanguage(), { style: 'percent' }).format(view.leftPercent / 100);
  } catch (_error) {
    return view.leftPercent + '%';
  }
}

// The sentence for how the trial stands, as a catalog template and its values.
function fsbTrialLine(view) {
  if (view.phase === 'over') {
    return { english: 'Your Complimentary Credits are used up. Choose another provider above and add your own API key to keep going.' };
  }
  if (view.phase === 'paused') {
    // What is left stays: a pause takes nothing of it. No line says when the pause ends.
    return {
      english: '$LEFT$ left. Complimentary Credits are temporarily paused. To keep going now, choose another provider above and add your own API key.',
      subs: { left: fsbTrialPercent(view) }
    };
  }
  if (view.phase === 'limit') {
    return { english: 'No more Complimentary Credits can start on this network today. Try again tomorrow, or choose another provider above and add your own API key.' };
  }
  if (view.phase === 'unavailable') {
    return { english: 'Complimentary Credits are not available right now. Try again later, or choose another provider above and add your own API key.' };
  }
  return { english: '$LEFT$ left.', subs: { left: fsbTrialPercent(view) } };
}

async function readFsbTrialView() {
  let raw = null;
  try {
    const stored = await chrome.storage.local.get(FsbTrial.KEYS.state);
    raw = stored ? stored[FsbTrial.KEYS.state] : null;
  } catch (_error) {
    // Reads as a trial not yet begun.
  }
  return FsbTrial.view(raw, Date.now());
}

// Writes the terms, the meter and the line under it from what is stored.
async function renderFsbTrial() {
  const terms = document.getElementById('fsbTrialTerms');
  const status = document.getElementById('fsbTrialStatus');
  if (!globalThis.FsbTrial || !terms || !status) return null;
  const view = await readFsbTrialView();
  fsbUiSet(terms, 'Complimentary Credits have limited usage. Once they are used up, add your own API key to keep going.');
  const line = fsbTrialLine(view);
  fsbUiSet(status, line.english, line.subs);
  status.dataset.phase = view.phase;
  const meter = document.getElementById('fsbTrialMeter');
  const left = document.getElementById('fsbTrialLeft');
  if (meter) meter.setAttribute('aria-valuenow', String(view.leftPercent));
  if (left) left.style.width = view.leftPercent + '%';
  return view;
}

// Asks FSB's server how the trial stands and stores the answer, at most once a
// minute unless forced (Test Connection). Resolves with the answer, or null
// where nothing was asked, and with the view the block then shows.
async function refreshFsbTrial({ force = false } = {}) {
  if (!globalThis.FsbTrial) return { reply: null, view: null };
  await globalThis.FsbEnterpriseMode?.ready;   // it may hold the autopilot, and the trial with it
  if (globalThis.FsbPlatform?.caps?.builtInAI === false) return { reply: null, view: await renderFsbTrial() };
  if (fsbTrialAsking) return fsbTrialAsking;
  if (!force && Date.now() - fsbTrialAskedAt < FSB_TRIAL_ASK_EVERY_MS) return { reply: null, view: await renderFsbTrial() };
  fsbTrialAskedAt = Date.now();
  fsbTrialAsking = (async () => {
    await renderFsbTrial();
    let reply = null;
    try {
      const idKey = FsbTrial.KEYS.id;
      const before = await chrome.storage.local.get(idKey);
      const trialId = FsbTrial.isTrialId(before && before[idKey]) ? before[idKey] : null;
      reply = await FsbTrial.status({ trialId });
      // Read again before the write: a task may have stored its own answer
      // meanwhile. The key is FsbTrial.KEYS.state, written out for the scan of
      // this page's storage writes (tests/settings-schema.test.js).
      const now = await chrome.storage.local.get('fsbTrialState');
      await chrome.storage.local.set({ fsbTrialState: FsbTrial.applyStatus(now ? now.fsbTrialState : null, reply, Date.now()) });
    } catch (_error) {
      // The block keeps what was stored.
    }
    return { reply, view: await renderFsbTrial() };
  })();
  try {
    return await fsbTrialAsking;
  } finally {
    fsbTrialAsking = null;
  }
}

// Test Connection on the trial asks how the trial stands. It sends no prompt,
// so it costs the trial nothing.
async function checkFsbTrialConnection() {
  const provider = FsbTrial.PROVIDER;
  const model = FsbTrial.CONTRACT.CHAT_MODEL;
  const startTime = Date.now();
  const { reply, view } = await refreshFsbTrial({ force: true });
  const responseTime = Date.now() - startTime;
  if (reply && reply.ok === true && view && view.usable) {
    updateConnectionStatus('connected', 'Connected');
    if (elements.apiStatusCard) elements.apiStatusCard.style.display = 'none';
    addLog('info', 'Complimentary Credits reachable (' + responseTime + 'ms)');
    return { ok: true, provider, model, responseTime };
  }
  // The server's own answer where it gave one, else that it gave none.
  const line = view && !view.usable
    ? fsbTrialLine(view)
    : { english: 'FSB\'s server did not answer. Check your connection and try again.' };
  updateConnectionStatus('disconnected', 'Connection failed');
  updateApiStatusCard('disconnected', 'Connection Failed', line.english, line.subs);
  addLog('error', 'Complimentary Credits check failed (' + responseTime + 'ms): ' + ((reply && reply.reason) || 'no answer'));
  return { ok: false, provider, model, responseTime, error: fsbUiLine(line.english, line.subs), errorSource: line };
}

// ---- Sign in with OpenRouter (utils/openrouter-sign-in.js) -------------------
// The key OpenRouter issues is saved like a pasted one. openrouterSignIn keeps
// a fingerprint of it, never the key, so the group says "signed in" only while
// the field holds the key OpenRouter issued. The group stays hidden where the
// built-in autopilot is off or chrome.identity is missing (Safari). identity
// is an optional permission, asked for on the click.
const openRouterSignIn = { busy: false, fingerprint: '' };

function initOpenRouterSignIn() {
  const box = document.getElementById('openrouterSignIn');
  const SignIn = globalThis.FsbOpenRouterSignIn;
  if (!box || !SignIn || !SignIn.available(globalThis)) return;
  box.hidden = false;
  document.getElementById('openrouterSignInBtn')?.addEventListener('click', () => { void signInWithOpenRouter(); });
  document.getElementById('openrouterSignOutBtn')?.addEventListener('click', () => { void signOutOfOpenRouter(); });
  document.getElementById('openrouterApiKey')?.addEventListener('input', () => { void renderOpenRouterSignIn(); });
  chrome.storage.local.get(['openrouterSignIn'], (stored) => {
    const record = stored && stored.openrouterSignIn;
    openRouterSignIn.fingerprint = record && typeof record.fingerprint === 'string' ? record.fingerprint : '';
    void renderOpenRouterSignIn();
  });
}

// Sign in or Sign out, by the key in the field; the status shows `line`, or
// the signed-in line.
async function renderOpenRouterSignIn(line) {
  const box = document.getElementById('openrouterSignIn');
  if (!box || box.hidden || !globalThis.FsbOpenRouterSignIn) return;
  const key = (document.getElementById('openrouterApiKey')?.value || '').trim();
  const signedIn = !!openRouterSignIn.fingerprint && !!key
    && (await FsbOpenRouterSignIn.fingerprint(key, crypto)) === openRouterSignIn.fingerprint;
  const signInBtn = document.getElementById('openrouterSignInBtn');
  const signOutBtn = document.getElementById('openrouterSignOutBtn');
  if (signInBtn) {
    signInBtn.hidden = signedIn;
    signInBtn.disabled = openRouterSignIn.busy;
    signInBtn.setAttribute('aria-busy', openRouterSignIn.busy ? 'true' : 'false');
  }
  if (signOutBtn) signOutBtn.hidden = !signedIn;
  const status = document.getElementById('openrouterSignInStatus');
  if (status) fsbUiSet(status, line || (signedIn ? 'Signed in with OpenRouter.' : ''));
}

async function signInWithOpenRouter() {
  if (openRouterSignIn.busy) return;
  openRouterSignIn.busy = true;
  // Asked for first, while the click still counts as the user's: identity is
  // an optional permission, granted without a prompt. Safari has none, and the
  // sign-in runs in a tab there, for which FSB needs to see one local address.
  const inTab = FsbOpenRouterSignIn.inTab(globalThis);
  const asking = FsbOpenRouterSignIn.identityReady(globalThis)
    ? Promise.resolve(true)
    : chrome.permissions.request(inTab ? FsbOpenRouterSignIn.LOCAL_ORIGINS : { permissions: ['identity'] }).catch(() => false);
  await renderOpenRouterSignIn(inTab
    ? 'Waiting for OpenRouter. Finish signing in in the tab it opened.'
    : 'Waiting for OpenRouter. Finish signing in in the window it opened.');
  try {
    if (!(await asking) || !(inTab || FsbOpenRouterSignIn.identityReady(globalThis))) {
      throw Object.assign(new Error((inTab ? 'access to localhost' : 'the identity permission') + ' was not granted'), { reason: FsbOpenRouterSignIn.REASONS.failed });
    }
    const identity = inTab ? FsbOpenRouterSignIn.tabFlow(chrome) : chrome.identity;
    const key = await FsbOpenRouterSignIn.signIn({ identity, cryptoApi: crypto, fetchFn: (url, init) => fetch(url, init) });
    const record = { fingerprint: await FsbOpenRouterSignIn.fingerprint(key, crypto), at: Date.now() };
    const field = document.getElementById('openrouterApiKey');
    if (field) field.value = key;
    const saved = await FsbProviderKeys.seal({ openrouterApiKey: key });
    if (globalThis.FSBSettingsSync) globalThis.FSBSettingsSync.noteSelfWrite(saved);
    await chrome.storage.local.set({ openrouterApiKey: saved.openrouterApiKey, openrouterSignIn: record });
    openRouterSignIn.fingerprint = record.fingerprint;
    openRouterSignIn.busy = false;
    await renderOpenRouterSignIn();
    document.getElementById('openrouterSignOutBtn')?.focus();
    showToast('Signed in with OpenRouter. The key is stored locally in your browser.', 'success');
    addLog('info', 'Signed in with OpenRouter');
  } catch (error) {
    openRouterSignIn.busy = false;
    const reason = error && error.reason;
    await renderOpenRouterSignIn(reason === 'cancelled' ? 'Sign-in was cancelled.'
      : reason === 'unreachable' ? 'FSB could not reach OpenRouter. Check your connection and try again.'
        : 'OpenRouter did not finish the sign-in. Try again, or paste a key.');
    // The reason only: no code, verifier or key reaches the log.
    const detail = String((error && error.message) || error);
    if (reason === 'cancelled') addLog('info', 'OpenRouter sign-in was cancelled: ' + detail);
    else addLog('error', 'OpenRouter sign-in did not finish: ' + detail);
  }
}

async function signOutOfOpenRouter() {
  const field = document.getElementById('openrouterApiKey');
  if (field) field.value = '';
  const record = { fingerprint: '', at: Date.now() };
  if (globalThis.FSBSettingsSync) globalThis.FSBSettingsSync.noteSelfWrite({ openrouterApiKey: '' });
  await chrome.storage.local.set({ openrouterApiKey: '', openrouterSignIn: record });
  openRouterSignIn.fingerprint = '';
  await renderOpenRouterSignIn('Signed out. To revoke the key, delete it in your OpenRouter account.');
  document.getElementById('openrouterSignInBtn')?.focus();
  addLog('info', 'Signed out of OpenRouter');
}
// ---- end of Sign in with OpenRouter --------------------------------------------

function loadSettings() {
  cancelPendingProviderSettingsModelLoad();
  const loadGeneration = providerSettingsLoadGeneration;
  settingsLoads += 1;
  const load = settingsLoads;
  settingsLoaded = false;
  settingsReadError = '';
  heldProviderLoad = null;
  chrome.storage.local.get(Object.keys(defaultSettings), async (data) => {
    const refused = chrome.runtime.lastError;
    if (refused) {
      if (load === settingsLoads) settingsReadError = refused.message;
      addLog('error', 'Settings could not be loaded: ' + refused.message);
      return;
    }
    data = data || {};
    if (globalThis.FSBSettingsSync) globalThis.FSBSettingsSync.reset(data);
    fsbRecommendedAgentCap = await resolveRecommendedAgentCap();
    // The keys are saved encrypted. The sync above compares them that way; the form shows them readable.
    const opened = await FsbProviderKeys.openAll(data);
    if (load !== settingsLoads) return;   // a newer load fills the form
    unopenedKeys = FsbProviderKeys.FIELDS.filter((field) => data[field] && !opened[field]);
    if (unopenedKeys.length) addLog('warn', 'A saved provider key could not be opened. Enter it again: ' + unopenedKeys.join(', '));
    data = opened;
    const hasStoredAgentCap = Object.prototype.hasOwnProperty.call(data, 'fsbAgentCap')
      && typeof data.fsbAgentCap === 'number'
      && Number.isFinite(data.fsbAgentCap);
    const mergedSettings = { ...defaultSettings, ...data };
    // Where a coding agent cannot run the autopilot (Safari), a stored choice
    // of one reads as the API provider saved beside it, as the worker reads it.
    if (globalThis.FsbPlatform?.built?.delegation === false) mergedSettings.providerKind = 'api';
    const providerHelper = getProviderPanelHelper();
    const normalizedProviderSettings = providerHelper
      ? providerHelper.normalizeSettings(mergedSettings)
      : {
          providerKind: 'api',
          modelProvider: defaultSettings.modelProvider,
          agentProviderId: '',
          requiresProviderReselection: false,
          retiredAgentProviderId: ''
        };
    const settings = { ...mergedSettings, ...normalizedProviderSettings };
    if (!hasStoredAgentCap) {
      settings.fsbAgentCap = fsbRecommendedAgentCap;
    }
    
    // Handle legacy speedMode to new model format
    if (!settings.modelProvider && settings.speedMode) {
      settings.modelProvider = 'xai';
      settings.modelName = 'grok-4-1-fast'; // All legacy modes map to new default
    }

    // Every field is filled before the wait for the provider's model list below.
    // One filled after it would paint over what the user changed meanwhile, and a
    // Save before it would store the page's defaults.
    //
    // Provider inputs must be populated before provider selection starts live
    // discovery. The prior ordering started LM Studio discovery against the
    // default URL and then tried to restore the saved model on a fixed timer.
    if (elements.apiKey) elements.apiKey.value = settings.apiKey || '';
    if (elements.geminiApiKey) elements.geminiApiKey.value = settings.geminiApiKey || '';
    const openaiApiKey = document.getElementById('openaiApiKey');
    if (openaiApiKey) openaiApiKey.value = settings.openaiApiKey || '';
    const anthropicApiKey = document.getElementById('anthropicApiKey');
    if (anthropicApiKey) anthropicApiKey.value = settings.anthropicApiKey || '';
    const customApiKey = document.getElementById('customApiKey');
    if (customApiKey) customApiKey.value = settings.customApiKey || '';
    const customEndpoint = document.getElementById('customEndpoint');
    if (customEndpoint) customEndpoint.value = settings.customEndpoint || '';
    const openrouterApiKey = document.getElementById('openrouterApiKey');
    if (openrouterApiKey) openrouterApiKey.value = settings.openrouterApiKey || '';
    void renderOpenRouterSignIn();
    const lmstudioBaseUrl = document.getElementById('lmstudioBaseUrl');
    if (lmstudioBaseUrl) lmstudioBaseUrl.value = settings.lmstudioBaseUrl || 'http://localhost:1234';

    // Record the selection the form is about to be populated from, so "unchanged"
    // means the user did not touch what they were shown.
    persistedProviderSelection = {
      providerKind: settings.providerKind,
      modelProvider: settings.modelProvider,
      modelName: settings.modelName
    };

    // Max iterations
    const maxIter = settings.maxIterations || 100;
    if (elements.maxIterations) elements.maxIterations.value = maxIter;
    if (elements.maxIterationsSlider) elements.maxIterationsSlider.value = maxIter;
    if (elements.maxIterationsDisplay) elements.maxIterationsDisplay.textContent = maxIter;

    // Debug mode
    if (elements.debugMode) elements.debugMode.checked = settings.debugMode;

    // Element Cache Size
    const cacheSize = settings.elementCacheSize || 200;
    if (elements.elementCacheSize) elements.elementCacheSize.value = cacheSize;
    if (elements.elementCacheSizeDisplay) elements.elementCacheSizeDisplay.textContent = cacheSize;
    if (elements.elementCacheSizePreset) {
      const presetOption = elements.elementCacheSizePreset.querySelector(`option[value="${cacheSize}"]`);
      if (presetOption && cacheSize !== 'custom') {
        elements.elementCacheSizePreset.value = cacheSize;
        if (elements.elementCacheSizeCustomWrap) elements.elementCacheSizeCustomWrap.style.display = 'none';
      } else {
        elements.elementCacheSizePreset.value = 'custom';
        if (elements.elementCacheSizeCustomWrap) elements.elementCacheSizeCustomWrap.style.display = '';
        if (elements.elementCacheSizeCustom) {
          elements.elementCacheSizeCustom.value = cacheSize;
        }
      }
    }

    // Phase 241 D-05 / POOL-05: Agent Concurrency cap. Re-clamp on read in
    // case storage was tampered with (T-241-11) or set by an older build.
    // If the key is absent, show the RAM-based recommendation.
    if (elements.fsbAgentCap) {
      const capValue = (typeof settings.fsbAgentCap === 'number' && Number.isFinite(settings.fsbAgentCap))
        ? settings.fsbAgentCap
        : fsbRecommendedAgentCap;
      setAgentCapControlValue(capValue);
    }

    // Phase 243 Plan 04 / UI-03: initial paint of the "X of M active" counter.
    // Subsequent updates flow through chrome.storage.onChanged.
    if (typeof refreshActiveAgentCount === 'function') {
      refreshActiveAgentCount();
    }

    // Trigger Concurrency cap. Re-clamp on read in case storage was tampered
    // with or set by an older build.
    if (elements.fsbTriggerCap) {
      let triggerCapValue = (typeof settings.fsbTriggerCap === 'number' && Number.isFinite(settings.fsbTriggerCap))
        ? settings.fsbTriggerCap
        : 8;
      if (triggerCapValue < 1) triggerCapValue = 1;
      if (triggerCapValue > 64) triggerCapValue = 64;
      triggerCapValue = Math.floor(triggerCapValue);
      elements.fsbTriggerCap.value = String(triggerCapValue);
      if (elements.fsbTriggerCapDisplay) {
        elements.fsbTriggerCapDisplay.textContent = String(triggerCapValue);
      }
    }

    if (typeof refreshActiveTriggerCount === 'function') {
      refreshActiveTriggerCount();
    }

    if (elements.animatedActionHighlights) {
      elements.animatedActionHighlights.checked = settings.animatedActionHighlights ?? true;
    }

    // Phase 245 D-07: Action Change Reports toggle. Default true when key
    // absent (handles older builds whose storage doesn't have the key yet).
    if (elements.fsbChangeReportsEnabled) {
      elements.fsbChangeReportsEnabled.checked = settings.fsbChangeReportsEnabled ?? true;
    }

    if (elements.fsbMcpSessionRecordingEnabled) {
      elements.fsbMcpSessionRecordingEnabled.checked = globalThis.FsbEnterpriseMode?.current?.values.fsbMcpSessionRecordingEnabled
        ?? (settings.fsbMcpSessionRecordingEnabled !== false);
    }
    if (elements.fsbPageRecordingEnabled) {
      elements.fsbPageRecordingEnabled.checked = globalThis.FsbEnterpriseMode?.current?.values.fsbPageRecordingEnabled
        ?? (settings.fsbPageRecordingEnabled !== false);
    }
    if (elements.fsbBackgroundRenderingEnabled) {
      elements.fsbBackgroundRenderingEnabled.checked = settings.fsbBackgroundRenderingEnabled !== false;
    }
    if (elements.fsbIconOpensSearch) {
      elements.fsbIconOpensSearch.checked = settings.fsbIconOpensSearch !== false;
    }
    if (elements.fsbMcpSessionRetentionDays) {
      const retentionDays = clampMcpSessionRetentionDays(settings.fsbMcpSessionRetentionDays);
      elements.fsbMcpSessionRetentionDays.value = String(retentionDays);
      refreshStepper(elements.fsbMcpSessionRetentionDays);
    }

    // Vault switches
    if (elements.enableLogin) {
      elements.enableLogin.checked = settings.enableLogin ?? false;
    }
    if (elements.enableSavedPayments) {
      elements.enableSavedPayments.checked = settings.enableSavedPayments ?? false;
    }

    // Voice transcription mode: 'auto' (default), 'fsb', 'browser' or 'whisper'.
    // One this browser does not offer (configureNativeVoiceInput) reads as Automatic.
    if (elements.sttProvider) {
      elements.sttProvider.value = normalizeSttProvider(settings.sttProvider);
      if (elements.sttProvider.selectedIndex < 0) elements.sttProvider.value = 'auto';
    }
    void renderSttQuota();
    const voiceInputEnabled = settings.voiceInputEnabled === true;
    persistedVoiceInputEnabled = voiceInputEnabled;
    if (elements.voiceInputEnabled) {
      elements.voiceInputEnabled.checked = voiceInputEnabled;
    }
    if (elements.voiceContinuous) {
      elements.voiceContinuous.checked = settings.voiceContinuous === true;
    }
    void renderVoiceMode();

    // Bring the custom-select widgets' visible labels back into sync with the
    // now-populated native <select> values. initFsbSelects() runs synchronously
    // at page init (before this async callback fires), so at wrap time the
    // <select>s still hold their default first option and the widget labels
    // freeze to that -- leaving e.g. modelProvider showing "xAI (Grok)" while
    // the saved value has been quietly updated to gemini/openai/etc. This runs
    // sync() on every enhanced select without dispatching a synthetic `change`
    // event, so app-level change listeners (markUnsavedChanges + discovery)
    // do not fire on page load.
    if (typeof syncFsbSelectLabels === 'function') syncFsbSelectLabels();
    settingsLoaded = true;

    // From here on only the provider and its model are left. Their list can take
    // seconds, and picking another provider meanwhile ends this load.
    if (loadGeneration !== providerSettingsLoadGeneration) return;
    const storedModelName = typeof data.modelName === 'string' ? data.modelName.trim() : '';
    const savedModelName = settings.modelProvider === 'lmstudio'
      ? storedModelName
      : settings.modelName;

    await loadProviderSettings(settings, savedModelName, loadGeneration);
  });
}

// The saved provider and its model, which asks the provider for its list. While
// Enterprise mode holds the autopilot nobody is asked: the saved choice is
// shown, and this runs again when the autopilot is back.
async function loadProviderSettings(settings, savedModelName, loadGeneration) {
  await globalThis.FsbEnterpriseMode?.ready;
  if (loadGeneration !== providerSettingsLoadGeneration) return;

  // Restore both latent provider choices before applying the saved kind.
  // Staging the model gives the existing discovery path its sticky previous
  // selection while allowing saved-agent loads to avoid API work entirely.
  stageLatentApiModel(savedModelName);
  providerPanelState.modelProvider = settings.modelProvider;
  providerPanelState.agentProviderId = settings.agentProviderId;
  providerPanelState.requiresProviderReselection = settings.requiresProviderReselection === true;
  providerPanelState.retiredAgentProviderId = settings.retiredAgentProviderId || '';
  const activeProviderId = settings.providerKind === 'agent'
    ? settings.agentProviderId
    : settings.modelProvider;
  let discoveryResult;
  const aiDisabled = globalThis.FsbPlatform?.caps?.builtInAI === false;
  heldProviderLoad = globalThis.FsbPlatform?.held
    ? () => loadProviderSettings(settings, savedModelName, providerSettingsLoadGeneration) : null;
  if (aiDisabled) {
    providerPanelState.providerKind = settings.providerKind;
    if (elements.modelProvider) elements.modelProvider.value = activeProviderId;
    renderProviderKind();
    updateApiKeyVisibility(settings.modelProvider);
    if (savedModelName && elements.modelName) {
      elements.modelName.replaceChildren(new Option(savedModelName, savedModelName, true, true));
      if (elements.modelSearch) elements.modelSearch.value = savedModelName;
    }
  } else if (providerPanelState.requiresProviderReselection) {
    providerPanelState.providerKind = 'agent';
    if (elements.modelProvider) elements.modelProvider.value = '';
    renderProviderKind();
    if (typeof syncFsbSelectLabels === 'function') syncFsbSelectLabels();
    discoveryResult = { ok: false, reason: 'provider_reselection_required' };
  } else {
    discoveryResult = await setProviderSelection(
      settings.providerKind,
      activeProviderId,
      { markDirty: false }
    );
  }
  if (loadGeneration !== providerSettingsLoadGeneration) return;

  if (!aiDisabled && settings.providerKind === 'api' && elements.modelName) {
    if (settings.modelProvider === 'lmstudio') {
      const models = discoveryResult && discoveryResult.ok && Array.isArray(discoveryResult.models)
        ? discoveryResult.models
        : [];
      const savedStillAvailable = !!savedModelName
        && models.some(model => String(model.id) === savedModelName);

      if (savedStillAvailable) {
        elements.modelName.value = savedModelName;
      } else if (models.length === 1) {
        // Safe legacy migration: there is no choice to make, so repair the
        // blank/stale stored value immediately and keep startup usable.
        const migratedModel = String(models[0].id || '');
        elements.modelName.value = migratedModel;
        await new Promise(resolve => {
          if (globalThis.FSBSettingsSync) globalThis.FSBSettingsSync.noteSelfWrite({ modelName: migratedModel });
          chrome.storage.local.set({ modelName: migratedModel }, resolve);
        });
        persistedProviderSelection.modelName = migratedModel;
        if (loadGeneration !== providerSettingsLoadGeneration) return;
        const ui = (typeof globalThis !== 'undefined') ? globalThis.FSBDiscoveryUI : null;
        if (ui && typeof ui.setDiscoveryStatus === 'function') {
          ui.setDiscoveryStatus({ kind: 'info', text: 'Using loaded model ' + migratedModel });
        }
      } else if (models.length > 1 && !savedStillAvailable) {
        markUnsavedChanges({ byUser: false });
      }

      // Local inference is intentionally not run just by opening Settings.
      // Live discovery establishes reachability; Test Connection remains an
      // explicit user action and uses the selected model exactly.
      updateApiKeyVisibility('lmstudio');
    } else {
      updateApiKeyVisibility(settings.modelProvider || defaultSettings.modelProvider);
      if (discoveryResult && discoveryResult.ok && discoveryResult.selectedModel) {
        elements.modelName.value = discoveryResult.selectedModel;
        const selectedModel = Array.isArray(discoveryResult.models)
          ? discoveryResult.models.find(model => String(model.id) === discoveryResult.selectedModel)
          : null;
        if (selectedModel) updateModelDescription(selectedModel.description);
        if (savedModelName && discoveryResult.previousSelectionPresent === false) {
          markUnsavedChanges({ byUser: false });
        }
        checkApiConnection();
      }
    }

    if (typeof globalThis !== 'undefined' && globalThis.FSBModelCombobox) {
      globalThis.FSBModelCombobox.refresh();
    }
  }

  // Phase 66.1 D-16: a setting written outside the panel while this load was
  // awaiting (the agent cap, provider discovery) is shown again now, so the
  // older snapshot used above does not hide it.
  if (globalThis.FSBSettingsSync) globalThis.FSBSettingsSync.reconcile();

  // The provider and model selects were filled since.
  if (typeof syncFsbSelectLabels === 'function') syncFsbSelectLabels();

  addLog('info', 'Settings loaded successfully');
}

// ---------------------------------------------------------------------------
// Phase 243 Plan 04 / UI-03 - Live current-active agent counter.
//
// Reads chrome.storage.session 'fsbAgentRegistry' (Phase 237 D-03 envelope),
// counts records keys EXCLUDING the legacy:* synthesized agents (Pitfall 1
// per 243-RESEARCH.md), and renders "N of M active" into the counter span.
//
// The pure helpers (computeActiveAgentCount / formatCounterText) are loaded
// from extension/ui/cap-counter-helpers.js BEFORE this script (see
// control_panel.html script-tag ordering).
// ---------------------------------------------------------------------------

let _capCounterDebounceHandle = null;

// Writes "N of M active" as a keyed template so it renders in the UI language
// and follows a language change; formatCounterText is the no-locale fallback.
function renderCapCounter(counterEl, active, cap) {
  if (globalThis.fsbUiLocale && typeof fsbUiLocale.markExact === 'function') {
    fsbUiLocale.markExact(counterEl, '$ACTIVE$ of $CAP$ active', { active: String(active), cap: String(cap) });
    return;
  }
  counterEl.textContent = (typeof formatCounterText === 'function')
    ? formatCounterText(active, cap)
    : (active + ' of ' + cap + ' active');
}

function scheduleRefreshActiveAgentCount() {
  // 100ms debounce — bulk registry writes during agent ramp-up
  // (8 agents x 1-3 tabs each = up to 24 storage events) collapse to a
  // single counter refresh. Pitfall 4 per 243-RESEARCH.md.
  if (_capCounterDebounceHandle !== null) {
    clearTimeout(_capCounterDebounceHandle);
  }
  _capCounterDebounceHandle = setTimeout(() => {
    _capCounterDebounceHandle = null;
    refreshActiveAgentCount();
  }, 100);
}

function refreshActiveAgentCount() {
  const counterEl = elements.fsbAgentCapCurrentActive;
  if (!counterEl) return;
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.session
      || typeof chrome.storage.session.get !== 'function') {
    return;
  }
  try {
    chrome.storage.session.get('fsbAgentRegistry', (result) => {
      // chrome.runtime.lastError swallow — counter is best-effort UI.
      if (chrome.runtime && chrome.runtime.lastError) {
        return;
      }
      const envelope = result && result.fsbAgentRegistry;
      const active = (typeof computeActiveAgentCount === 'function')
        ? computeActiveAgentCount(envelope)
        : 0;
      let cap = parseInt(elements.fsbAgentCap && elements.fsbAgentCap.value, 10);
      if (!Number.isFinite(cap)) cap = 8;
      renderCapCounter(counterEl, active, cap);
    });
  } catch (_e) {
    // Swallow — counter is purely informational and must never throw into
    // the options page.
  }
}

let _triggerCapCounterDebounceHandle = null;

function scheduleRefreshActiveTriggerCount() {
  if (_triggerCapCounterDebounceHandle !== null) {
    clearTimeout(_triggerCapCounterDebounceHandle);
  }
  _triggerCapCounterDebounceHandle = setTimeout(() => {
    _triggerCapCounterDebounceHandle = null;
    refreshActiveTriggerCount();
  }, 100);
}

function refreshActiveTriggerCount() {
  const counterEl = elements.fsbTriggerCapCurrentActive;
  if (!counterEl) return;
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.session
      || typeof chrome.storage.session.get !== 'function') {
    return;
  }
  try {
    chrome.storage.session.get('fsbTriggerRegistry', (result) => {
      if (chrome.runtime && chrome.runtime.lastError) {
        return;
      }
      const envelope = result && result.fsbTriggerRegistry;
      const active = (typeof computeActiveTriggerCount === 'function')
        ? computeActiveTriggerCount(envelope)
        : 0;
      let cap = parseInt(elements.fsbTriggerCap && elements.fsbTriggerCap.value, 10);
      if (!Number.isFinite(cap)) cap = 8;
      renderCapCounter(counterEl, active, cap);
    });
  } catch (_e) {
    // Swallow — counter is purely informational and must never throw into
    // the options page.
  }
}

function normalizeProviderFormSelection() {
  if (providerPanelState.requiresProviderReselection === true) {
    if (elements.modelProvider) elements.modelProvider.value = '';
    renderProviderKind();
    return {
      providerKind: 'agent',
      modelProvider: providerPanelState.modelProvider,
      agentProviderId: '',
      requiresProviderReselection: true,
      retiredAgentProviderId: providerPanelState.retiredAgentProviderId
    };
  }
  const providerHelper = getProviderPanelHelper();
  const normalizedProviderSettings = providerHelper
    ? providerHelper.normalizeSettings({
        providerKind: providerPanelState.providerKind,
        modelProvider: providerPanelState.modelProvider,
        agentProviderId: providerPanelState.agentProviderId
      })
    : {
        providerKind: 'api',
        modelProvider: defaultSettings.modelProvider,
        agentProviderId: '',
        requiresProviderReselection: false,
        retiredAgentProviderId: ''
      };
  providerPanelState.providerKind = normalizedProviderSettings.providerKind;
  providerPanelState.modelProvider = normalizedProviderSettings.modelProvider;
  providerPanelState.agentProviderId = normalizedProviderSettings.agentProviderId;
  providerPanelState.requiresProviderReselection =
    normalizedProviderSettings.requiresProviderReselection === true;
  providerPanelState.retiredAgentProviderId = normalizedProviderSettings.retiredAgentProviderId || '';
  if (elements.modelProvider) {
    elements.modelProvider.value = normalizedProviderSettings.providerKind === 'agent'
      ? normalizedProviderSettings.agentProviderId
      : normalizedProviderSettings.modelProvider;
  }
  renderProviderKind();
  if (typeof syncFsbSelectLabels === 'function') syncFsbSelectLabels();
  return normalizedProviderSettings;
}

function validateProviderReselection(providerSettings) {
  if (providerSettings.requiresProviderReselection !== true) return true;
  showToast('Choose and save another AI provider before starting a new task', 'error');
  updateConnectionStatus('disconnected', 'AI provider required');
  return false;
}

function validateLmStudioSettingsSelection(providerSettings, selectedModelName) {
  if (providerSettings.providerKind !== 'api'
      || providerSettings.modelProvider !== 'lmstudio'
      || selectedModelName) return true;
  if (persistedProviderSelection.modelName
      && providerSelectionMatchesPersisted(providerSettings, selectedModelName)) return true;
  showToast('Load and select an LM Studio chat model before saving', 'error');
  updateConnectionStatus('disconnected', 'LM Studio model required');
  updateApiStatusCard(
    'disconnected',
    'Model Required',
    'Start LM Studio, load a chat model, then refresh and select it.'
  );
  return false;
}

// True when saving would leave the stored provider selection byte-for-byte as
// it already is. An empty selection is what a wiped dropdown reports -- no API
// key yet, a discovery call that failed or is still running, LM Studio closed --
// and saveSettings keeps the stored model in that case, so the selection still
// ends up unchanged.
function providerSelectionMatchesPersisted(providerSettings, selectedModelName) {
  return persistedProviderSelection.providerKind === providerSettings.providerKind
    && persistedProviderSelection.modelProvider === providerSettings.modelProvider
    && (selectedModelName === ''
      || persistedProviderSelection.modelName === selectedModelName);
}

function validateHostedApiSettingsSelection(providerSettings, selectedModelName) {
  if (providerSettings.providerKind !== 'api'
      || !isHostedApiProvider(providerSettings.modelProvider)) return true;

  // saveSettings() is the single writer for every field on this page, so a
  // refusal here also discards unrelated edits. Only hold back a save that would
  // put a new, unverified provider selection into storage; a first run that has
  // not chosen one yet, and a reload whose discovery call failed, still save.
  if (providerSelectionMatchesPersisted(providerSettings, selectedModelName)) return true;

  const provider = providerSettings.modelProvider;
  const apiKey = getHostedApiKeyValue(provider);
  const ui = (typeof globalThis !== 'undefined') ? globalThis.FSBDiscoveryUI : null;
  const ready = !!apiKey
    && !!selectedModelName
    && ui
    && typeof ui.isHostedSelectionReady === 'function'
    && ui.isHostedSelectionReady(provider, selectedModelName);
  if (ready) return true;

  const missingKey = !apiKey;
  const message = missingKey
    ? 'Provide an API key before saving this provider'
    : 'Load an available model from this provider before saving';
  showToast(message, 'error');
  updateConnectionStatus('disconnected', missingKey ? 'API key required' : 'Model list required');
  updateApiStatusCard(
    'disconnected',
    missingKey ? 'API Key Required' : 'Models Required',
    message
  );
  return false;
}

function normalizeLmStudioSettingsBaseUrl(rawBaseUrl) {
  const discovery = (typeof globalThis !== 'undefined')
    ? globalThis.FSBModelDiscovery
    : null;
  if (discovery && typeof discovery.normalizeLmStudioBaseUrl === 'function') {
    return discovery.normalizeLmStudioBaseUrl(rawBaseUrl);
  }
  if (typeof normalizeProviderBaseUrl === 'function') {
    return normalizeProviderBaseUrl('lmstudio', rawBaseUrl);
  }
  let url = String(rawBaseUrl || 'http://localhost:1234').trim()
    .replace(/\/v1\/chat\/completions\/?$/i, '')
    .replace(/\/v1\/?$/i, '')
    .replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(url)) url = 'http://' + url;
  return url || 'http://localhost:1234';
}

let sttProviderPicked = false;

// Picking Automatic or the free trial again lifts the hour in which a trial
// that was not available is left alone, never a pause, a full day or its end
// (FsbTrial.clearCooldown).
async function clearFsbVoiceCooldown() {
  if (!globalThis.FsbTrial) return;
  try {
    const { fsbTrialState } = await chrome.storage.local.get('fsbTrialState');
    if (!fsbTrialState) return;
    await chrome.storage.local.set({ fsbTrialState: FsbTrial.clearCooldown(fsbTrialState) });
  } catch (_error) {
    // The hour also ends on its own.
  }
}

// The worker asks OpenRouter and OpenAI which models they list for the saved
// keys. The Voice Input card asks for it when it opens with voice input on.
function askForVoiceModels() {
  if (globalThis.FsbPlatform?.caps?.voiceInput === false || !elements.voiceInputEnabled?.checked) return;
  chrome.runtime.sendMessage({ action: 'checkVoiceModels' }).catch(() => {});
}

// How the free trial stands, when the next press of the mic would go to it: it
// is picked, or Automatic finds no key of the user's that can do it. Else null.
async function fsbTrialForVoice() {
  const { FsbVoiceModels: models, FsbTrial: trial } = globalThis;
  if (!models || !trial) return null;
  const provider = normalizeSttProvider(elements.sttProvider?.value);
  const stored = await chrome.storage.local.get([models.STORAGE_KEY, trial.KEYS.state, ...Object.values(models.KEY_FIELDS)]);
  const keys = Object.fromEntries(models.SERVICES.map((service) => [service, stored[models.KEY_FIELDS[service]]]));
  const view = trial.view(stored[trial.KEYS.state], Date.now());
  const without = globalThis.FsbPlatform?.caps?.micHost === 'native' ? models.NATIVE_WITHOUT : [];
  const [first] = models.route({ provider, keys, state: stored[models.STORAGE_KEY], now: Date.now(), trial: view.usable, without });
  return first && first.engine === models.TRIAL ? view : null;
}

// What is stored that decides whether "Only me" hears the user.
function fsbHearsOnlyMeBy() {
  const { FsbVoiceModels: models, FsbTrial: trial } = globalThis;
  return ['sttProvider', 'voiceContinuous', models.STORAGE_KEY, trial.KEYS.state, ...Object.values(models.KEY_FIELDS)];
}

// Whether "Only me" has an engine that hands FSB the sound, for continuous mode
// or for dictation. The worker asks the same of a press (utils/voice-session.js).
async function fsbHearsOnlyMe() {
  const { FsbVoiceModels: models, FsbTrial: trial } = globalThis;
  const stored = await chrome.storage.local.get(fsbHearsOnlyMeBy());
  const now = Date.now();
  const has = {
    provider: stored.sttProvider, state: stored[models.STORAGE_KEY], now, voiceOn: true,
    keys: Object.fromEntries(models.SERVICES.map((service) => [service, stored[models.KEY_FIELDS[service]]])),
    trial: trial.usable(stored[trial.KEYS.state], now)
  };
  const talk = stored.voiceContinuous === true ? models.continuous(has) : { ok: false };
  // A key nobody has checked yet is checked by the press itself.
  return talk.ok || talk.reason === 'unchecked' || models.routeForLock(has).length > 0;
}

// What the free trial has left, shown only while it does the mic's work. The
// numbers come from FSB's server, as last stored.
async function renderSttQuota() {
  const line = document.getElementById('sttQuotaLine');
  if (!line) return;
  let view = null;
  try {
    view = await fsbTrialForVoice();
  } catch (_error) {
    view = null;
  }
  if (!view) {
    line.hidden = true;
    return;
  }
  fsbUiSet(line, 'The mic uses your Complimentary Credits now: $LEFT$ left.', { left: fsbTrialPercent(view) });
  line.hidden = false;
}

// Continuous voice mode can be switched on once voice input is on and
// OpenRouter has a key and both of its models, or the free trial can be used.
// Shown again when any of that changes, saved or not.
async function renderVoiceMode() {
  const line = document.getElementById('voiceContinuousWhy');
  const { FsbVoiceModels: models, FSBVoiceInputSettings: module, FsbTrial: trial } = globalThis;
  if (!line || !elements.voiceContinuous || !models || !module) return;
  let stored = {};
  try {
    stored = await chrome.storage.local.get([models.STORAGE_KEY, 'fsbTrialState', ...Object.values(models.KEY_FIELDS)]);
  } catch (_error) {
    // Reads as no key and a trial not yet begun.
  }
  module.renderContinuous({
    toggle: elements.voiceContinuous, line, models, stored,
    trial: !!trial && trial.usable(stored.fsbTrialState, Date.now()),
    voiceOn: elements.voiceInputEnabled?.checked === true, now: Date.now(), write: fsbUiSet
  });
}

function saveSettings() {
  if (!settingsLoaded) {
    if (settingsReadError) showToast(fsbUiLine('Failed to save: $ERROR$', { error: settingsReadError }), 'error');
    else showToast('Loading...', 'info');
    return false;
  }
  const normalizedProviderSettings = normalizeProviderFormSelection();
  const previousVoiceInputEnabled = persistedVoiceInputEnabled;
  const selectedModelName = String(elements.modelName?.value || '').trim();
  if (globalThis.FsbPlatform?.caps?.builtInAI !== false && !validateProviderReselection(normalizedProviderSettings)) return false;
  const rawLmStudioBaseUrl = (document.getElementById('lmstudioBaseUrl')?.value || 'http://localhost:1234').trim();
  const normalizedLmStudioBaseUrl = normalizeLmStudioSettingsBaseUrl(rawLmStudioBaseUrl);
  const settings = {
    providerKind: normalizedProviderSettings.providerKind,
    agentProviderId: normalizedProviderSettings.agentProviderId,
    modelProvider: normalizedProviderSettings.modelProvider,
    modelName: selectedModelName || persistedProviderSelection.modelName || fallbackModelFor(normalizedProviderSettings.modelProvider),
    apiKey: (elements.apiKey?.value || '').trim(),
    geminiApiKey: (elements.geminiApiKey?.value || '').trim(),
    openaiApiKey: (document.getElementById('openaiApiKey')?.value || '').trim(),
    anthropicApiKey: (document.getElementById('anthropicApiKey')?.value || '').trim(),
    customApiKey: (document.getElementById('customApiKey')?.value || '').trim(),
    customEndpoint: (document.getElementById('customEndpoint')?.value || '').trim(),
    openrouterApiKey: (document.getElementById('openrouterApiKey')?.value || '').trim(),
    lmstudioBaseUrl: normalizedLmStudioBaseUrl,
    maxIterations: parseInt(elements.maxIterations?.value) || 20,
    debugMode: elements.debugMode?.checked ?? false,
    elementCacheSize: parseInt(elements.elementCacheSize?.value) || 200,
    animatedActionHighlights: elements.animatedActionHighlights?.checked ?? true,
    // enableLogin and enableSavedPayments are saved by ui/vault-page.js as
    // they change; writing them here could undo one FSB turned on since
    // this page loaded.
    sttProvider: normalizeSttProvider(elements.sttProvider?.value),
    voiceInputEnabled: elements.voiceInputEnabled?.checked ?? false,
    voiceContinuous: elements.voiceContinuous?.checked ?? false,
    // Phase 241 D-05 / POOL-05: Agent Concurrency cap. Defense-in-depth
    // layer 2 (input clamp = layer 1; SW setCap on storage.onChanged = layer 3).
    // Phase 241 WR-02: clamp at the write site for symmetry with the load
    // path so DevTools-tampered values or stale settings exports cannot
    // persist out-of-range cap values to chrome.storage.local.
    fsbAgentCap: (function() {
      var raw = parseInt(elements.fsbAgentCap?.value, 10);
      return clampAgentCapValue(raw, fsbRecommendedAgentCap);
    })(),
    fsbTriggerCap: (function() {
      var raw = parseInt(elements.fsbTriggerCap?.value, 10);
      if (!Number.isFinite(raw)) return 8;
      if (raw < 1) return 1;
      if (raw > 64) return 64;
      return raw;
    })(),
    // Phase 245 D-07: persist Action Change Reports toggle. Default true so
    // builds where the user has never visited the toggle still emit reports.
    fsbChangeReportsEnabled: elements.fsbChangeReportsEnabled?.checked ?? true,
    fsbMcpSessionRecordingEnabled: elements.fsbMcpSessionRecordingEnabled?.checked ?? true,
    fsbMcpSessionRetentionDays: clampMcpSessionRetentionDays(elements.fsbMcpSessionRetentionDays?.value),
    fsbPageRecordingEnabled: elements.fsbPageRecordingEnabled?.checked ?? true
  };

  // Phase 66.1 D-16: the provider guards judge only a selection this Save
  // writes. When the provider group changed outside the panel and the user
  // has not touched it, filterForSave below leaves it out, so an unrelated
  // edit must still save (an MCP switch to lmstudio stores an empty model).
  // Reading the form above has no side effect, so a refusal here loses nothing.
  const providerGroupWritten = !globalThis.FSBSettingsSync
    || globalThis.FSBSettingsSync.willWriteProviderGroup();
  if (providerGroupWritten && globalThis.FsbPlatform?.caps?.builtInAI !== false) {
    if (!validateLmStudioSettingsSelection(normalizedProviderSettings, selectedModelName)) return false;
    if (!validateHostedApiSettingsSelection(normalizedProviderSettings, selectedModelName)) return false;
  }

  // Phase 66.1 D-16: leave out keys another writer changed that the user has
  // not touched, then record what this Save actually writes and which fields
  // it covers.
  const enterprise = globalThis.FsbEnterpriseMode;
  for (const key of Object.keys(settings)) {
    if (globalThis.FsbPlatform?.isUnavailableSetting?.(key)
        || (enterprise && enterprise.current?.enabled !== false && Object.hasOwn(enterprise.forced, key))) {
      delete settings[key];
    }
  }
  // A key that did not open shows as an empty field. Nobody emptied it, so it stays as it is until one is typed.
  for (const field of unopenedKeys) if (!settings[field]) delete settings[field];
  let touchedAtSave = null;
  let recorded = [];
  if (globalThis.FSBSettingsSync) {
    globalThis.FSBSettingsSync.filterForSave(settings);
    touchedAtSave = globalThis.FSBSettingsSync.inspect().touched;
  }

  const changes = dashboardState.changes;
  // Nothing was stored. The form, its Save bar and the touched marks stay for another try.
  const notStored = (message) => {
    if (globalThis.FSBSettingsSync) globalThis.FSBSettingsSync.dropSelfWrites(recorded);
    showToast(fsbUiLine('Failed to save: $ERROR$', { error: message }), 'error');
    addLog('error', 'Settings could not be saved: ' + message);
  };
  const onStored = () => {
    const refused = chrome.runtime.lastError;
    if (refused) {
      notStored(refused.message);
      return;
    }
    const wroteVoiceInput = Object.prototype.hasOwnProperty.call(settings, 'voiceInputEnabled');
    if (wroteVoiceInput) persistedVoiceInputEnabled = settings.voiceInputEnabled;
    if (sttProviderPicked && ['auto', 'fsb'].includes(settings.sttProvider)) void clearFsbVoiceCooldown();
    sttProviderPicked = false;
    const previousProviderSelection = persistedProviderSelection;
    const wrote = (key) => Object.prototype.hasOwnProperty.call(settings, key);
    persistedProviderSelection = {
      providerKind: wrote('providerKind') ? settings.providerKind : previousProviderSelection.providerKind,
      modelProvider: wrote('modelProvider') ? settings.modelProvider : previousProviderSelection.modelProvider,
      modelName: wrote('modelName') ? settings.modelName : previousProviderSelection.modelName
    };
    unopenedKeys = unopenedKeys.filter((field) => !wrote(field));
    if (globalThis.FSBSettingsSync) globalThis.FSBSettingsSync.noteSaved(Object.keys(settings), touchedAtSave);
    if (dashboardState.changes === changes) {
      dashboardState.hasUnsavedChanges = false;
      dashboardState.changedByUser = false;
      hideSaveBar();
    }
    showToast('Settings saved successfully', 'success');
    addLog('info', 'Settings saved successfully');
    
    // Update connection status if API key changed
    if (settings.providerKind === 'api' && settings.apiKey) {
      checkApiConnection();
    }

    if (voiceInputSettingsController && wroteVoiceInput) {
      void voiceInputSettingsController.handleSavedChange(
        previousVoiceInputEnabled,
        settings.voiceInputEnabled
      );
    }
  };
  // The keys are encrypted first. Where that fails, nothing is stored.
  FsbProviderKeys.seal(settings).then((sealed) => {
    if (globalThis.FSBSettingsSync) recorded = globalThis.FSBSettingsSync.noteSelfWrite(sealed);
    chrome.storage.local.set(sealed, onStored);
  }, (error) => notStored(error.message));
  return true;
}

function discardChanges() {
  loadSettings();
  dashboardState.hasUnsavedChanges = false;
  dashboardState.changedByUser = false;
  hideSaveBar();
  showToast('Changes discarded', 'warning');
  addLog('info', 'Changes discarded');
}

// byUser is false when a load has to offer another model than the saved one: the
// Save bar shows, and leaving the page asks nothing.
function markUnsavedChanges({ byUser = true } = {}) {
  dashboardState.changes += 1;
  if (byUser) dashboardState.changedByUser = true;
  if (!dashboardState.hasUnsavedChanges) {
    dashboardState.hasUnsavedChanges = true;
    showSaveBar();
  }
}

// One timer for both, so the last call wins: a bar still sliding out must not
// hide the one a new change has just brought back.
let saveBarTimer = null;

function showSaveBar() {
  if (elements.saveBar) {
    clearTimeout(saveBarTimer);
    elements.saveBar.style.display = 'block';
    saveBarTimer = setTimeout(() => elements.saveBar.classList.add('show'), 10);
  }
}

function hideSaveBar() {
  if (elements.saveBar) {
    clearTimeout(saveBarTimer);
    elements.saveBar.classList.remove('show');
    saveBarTimer = setTimeout(() => elements.saveBar.style.display = 'none', 200);
  }
}


function togglePasswordVisibility(fieldId) {
  const field = document.getElementById(fieldId);
  const button = document.getElementById(`toggle${fieldId.charAt(0).toUpperCase() + fieldId.slice(1)}`);
  
  if (field && button) {
    const isPassword = field.type === 'password';
    field.type = isPassword ? 'text' : 'password';
    
    const icon = button.querySelector('i');
    if (icon) {
      icon.className = isPassword ? 'fas fa-eye-slash' : 'fas fa-eye';
    }
  }
}

async function checkApiConnection() {
  if (globalThis.FsbPlatform?.caps?.builtInAI === false) return;
  // Test the values currently visible in the form, including unsaved edits.
  dashboardState.connectionStatus = 'checking';
  updateConnectionStatus('checking', 'Checking connection...');

  try {
    const provider = providerPanelState.modelProvider || defaultSettings.modelProvider;
    if (isFsbTrialProvider(provider)) return await checkFsbTrialConnection();
    const selectedModelName = String(elements.modelName?.value || '').trim();
    if (provider === 'lmstudio' && !selectedModelName) {
      const error = 'Load and select an LM Studio chat model before testing the connection.';
      updateConnectionStatus('disconnected', 'LM Studio model required');
      updateApiStatusCard('disconnected', 'Model Required', error);
      addLog('error', error);
      return { ok: false, provider: provider, model: '', error: error };
    }
    const modelName = selectedModelName;
    const lmstudioConnectionBaseUrl = normalizeLmStudioSettingsBaseUrl(
      document.getElementById('lmstudioBaseUrl')?.value || 'http://localhost:1234'
    );

    const PROVIDER_KEY_GETTERS = {
      xai:        function () { return (elements.apiKey?.value || '').trim(); },
      gemini:     function () { return (elements.geminiApiKey?.value || '').trim(); },
      openai:     function () { return (document.getElementById('openaiApiKey')?.value || '').trim(); },
      anthropic:  function () { return (document.getElementById('anthropicApiKey')?.value || '').trim(); },
      custom:     function () { return (document.getElementById('customApiKey')?.value || '').trim(); },
      openrouter: function () { return (document.getElementById('openrouterApiKey')?.value || '').trim(); },
      lmstudio:   function () { return ''; }
    };
    const PROVIDER_NAMES = {
      xai: 'xAI',
      gemini: 'Gemini',
      openai: 'OpenAI',
      anthropic: 'Anthropic',
      custom: 'Custom',
      openrouter: 'OpenRouter',
      lmstudio: 'LM Studio'
    };

    const apiKey = (PROVIDER_KEY_GETTERS[provider] || function () { return ''; })();
    if (!apiKey && provider !== 'lmstudio') {
      updateConnectionStatus('disconnected', 'No API key configured');
      updateApiStatusCard('disconnected', 'No API Key', 'Configure your $NAME$ API key to get started', { name: PROVIDER_NAMES[provider] || provider });
      return {
        ok: false,
        provider: provider,
        model: modelName,
        error: `${PROVIDER_NAMES[provider] || provider} API key is required`
      };
    }

    if (isHostedApiProvider(provider)) {
      const discoveryUi = (typeof globalThis !== 'undefined') ? globalThis.FSBDiscoveryUI : null;
      const ready = !!modelName
        && discoveryUi
        && typeof discoveryUi.isHostedSelectionReady === 'function'
        && discoveryUi.isHostedSelectionReady(provider, modelName);
      if (!ready) {
        const error = 'Load the current model list before testing the connection.';
        updateConnectionStatus('disconnected', 'Model list required');
        updateApiStatusCard('disconnected', 'Models Required', error);
        addLog('error', error);
        return { ok: false, provider: provider, model: '', error: error };
      }
    }

    const config = {
      apiKey: apiKey,
      model: modelName,
      baseUrl: provider === 'custom' ? (document.getElementById('customEndpoint')?.value || '').trim()
             : provider === 'lmstudio' ? (lmstudioConnectionBaseUrl + '/v1')
             : undefined
    };

    const startTime = Date.now();
    try {
      await new Promise((resolve, reject) => {
        chrome.runtime.sendMessage(
          { action: 'test-connection', provider: provider, config: config },
          function (response) {
            if (chrome.runtime.lastError) {
              reject(new Error(chrome.runtime.lastError.message));
              return;
            }
            if (!response || !response.ok) {
              reject(new Error((response && response.error) || 'Unknown error'));
              return;
            }
            resolve();
          }
        );
      });
      const responseTime = Date.now() - startTime;
      updateConnectionStatus('connected', 'Connected');
      // Hide status card on success - only show on errors
      if (elements.apiStatusCard) {
        elements.apiStatusCard.style.display = 'none';
      }
      addLog('info', 'API connection successful (' + responseTime + 'ms) with model: ' + modelName);
      return { ok: true, provider: provider, model: modelName, responseTime: responseTime };
    } catch (err) {
      const responseTime = Date.now() - startTime;
      const errMsg = (err && err.message) ? err.message : 'Unknown error';
      updateConnectionStatus('disconnected', 'Connection failed');
      updateApiStatusCard('disconnected', 'Connection Failed', errMsg);
      addLog('error', 'API connection failed (' + responseTime + 'ms): ' + errMsg);
      return {
        ok: false,
        provider: provider,
        model: modelName,
        responseTime: responseTime,
        error: errMsg
      };
    }
  } catch (error) {
    updateConnectionStatus('disconnected', 'Connection error');
    updateApiStatusCard('disconnected', 'Connection Error', error.message);
    addLog('error', 'API connection error: ' + error.message);
    return { ok: false, error: error.message || 'Connection error' };
  }
}

function updateConnectionStatus(status, text) {
  dashboardState.connectionStatus = status;
  
  if (elements.connectionStatus) {
    const dot = elements.connectionStatus.querySelector('.status-dot');
    
    if (dot) {
      dot.className = `fas fa-circle status-dot ${status}`;
    }
  }
}

// detail may be a catalog template with detailSubs; it is passed unfilled so
// the card keeps its key and follows a language change.
function updateApiStatusCard(status, title, detail, detailSubs) {
  if (elements.apiStatusCard) {
    elements.apiStatusCard.style.display = 'block';
    elements.apiStatusCard.className = `api-status-card ${status}`;

    const icon = elements.apiStatusCard.querySelector('.status-icon i');
    const titleElement = elements.apiStatusCard.querySelector('.status-title');
    const detailElement = elements.apiStatusCard.querySelector('.status-detail');

    if (icon) {
      icon.className = status === 'checking' ? 'fas fa-spinner fa-spin' :
                     status === 'connected' ? 'fas fa-check-circle' :
                     'fas fa-exclamation-triangle';
    }

    if (titleElement) {
      if (globalThis.fsbUiLocale && typeof fsbUiLocale.markExact === 'function') fsbUiLocale.markExact(titleElement, title);
      else titleElement.textContent = title;
    }
    if (detailElement) {
      if (globalThis.fsbUiLocale && typeof fsbUiLocale.markExact === 'function') fsbUiLocale.markExact(detailElement, detail, detailSubs);
      else detailElement.textContent = detailSubs ? fsbUiLine(detail, detailSubs) : detail;
    }
  }
}

// The background's failed connection-test sentences as English templates:
// $NAME$ is the provider label and $COMMAND$ a CLI command. Matching the
// filled sentence back to its template lets the result render from the
// catalog in the UI language.
function agentConnectionFailureTemplates() {
  return [
    '$NAME$ is not installed or is not on PATH.',
    '$NAME$ must be updated to a supported version.',
    '$NAME$ was found at a supported version, but its isolation or protocol profile could not be verified.',
    '$NAME$ could not start the required strict sandbox. Resolve the local sandbox environment problem and try again.',
    '$NAME$ is missing a capability required by FSB.',
    '$NAME$ capabilities have not been verified. Refresh provider status and check that the native helper is up to date.',
    '$NAME$ private configuration could not be verified.',
    '$NAME$ returned an incompatible protocol response.',
    '$NAME$ changed while it was being checked. Try again.',
    'Sign in to $NAME$ locally, then try again.',
    'Connect SuperGrok to the private FSB Grok Build profile, then try again.',
    '$NAME$ did not respond within 60 seconds.',
    '$NAME$ connection test was cancelled.',
    '$NAME$ returned an invalid response.',
    '$NAME$ attempted to use tools during validation.',
    '$NAME$ could not complete the validation request.',
    '$NAME$ validation cleanup did not settle safely.',
    'Install the FSB native helper, then try again: $COMMAND$',
    'The FSB native helper is paired with a different extension. Reset pairing with: $COMMAND$. Then try again so FSB can pair this extension automatically.',
    'The local FSB service did not publish a usable session. Restart it and try again.',
    'The local FSB agent service could not be reached. Try again.',
    'Install the FSB native helper for this browser and extension, then try again.',
    'Select a supported agent provider.',
    'Connection test failed'
  ];
}

// Returns { english, subs } for a sentence that fills one of the templates
// above, or null when none matches; the sentence is then shown as sent.
function agentConnectionFailureSource(message) {
  if (typeof message !== 'string' || !message) return null;
  const templates = agentConnectionFailureTemplates();
  for (let i = 0; i < templates.length; i++) {
    const english = templates[i];
    const parts = english.split(/\$([A-Z_]+)\$/);
    const names = [];
    let pattern = '^';
    for (let p = 0; p < parts.length; p++) {
      if (p % 2 === 1) {
        names.push(parts[p].toLowerCase());
        pattern += '(.+?)';
      } else {
        pattern += parts[p].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      }
    }
    const match = new RegExp(pattern + '$').exec(message);
    if (!match) continue;
    if (!names.length) return { english };
    const subs = {};
    names.forEach((name, n) => { subs[name] = match[n + 1]; });
    return { english, subs };
  }
  return null;
}

async function runFullApiTest() {
  if (globalThis.FsbPlatform?.caps?.builtInAI === false) return;
  if (!elements.fullApiTest
      || !elements.testResults
      || providerPanelState.requiresProviderReselection === true) return;

  elements.fullApiTest.disabled = true;
  elements.fullApiTest.innerHTML = '<i class="fas fa-spinner fa-spin"></i> <span data-i18n="panel_6c02a28421">'
    + escapeHtml((globalThis.fsbUiLocale && fsbUiLocale.line) ? fsbUiLocale.line('Testing...') : 'Testing...') + '</span>';
  elements.testResults.classList.remove('show');

  try {
    const isAgent = providerPanelState.providerKind === 'agent';
    const providerId = isAgent
      ? providerPanelState.agentProviderId
      : providerPanelState.modelProvider;
    const providerName = isAgent
      ? getAgentProviderLabel(providerId)
      : {
          fsb: fsbUiLine('Complimentary Credits'),
          xai: 'xAI',
          gemini: 'Gemini',
          openai: 'OpenAI',
          anthropic: 'Anthropic',
          custom: 'Custom',
          openrouter: 'OpenRouter',
          lmstudio: 'LM Studio'
        }[providerId] || providerId;

    let result;
    if (isAgent) {
      const response = await chrome.runtime.sendMessage({
        action: 'testAgentProviderConnection',
        providerId: providerId
      });
      const ok = !!(response && response.success === true && response.ok === true);
      result = ok
        ? { ok: true }
        : {
            ok: false,
            error: response && typeof response.message === 'string'
              ? response.message
              : (response && typeof response.errorCode === 'string'
                  ? response.errorCode.replace(/_/g, ' ')
                  : 'Connection test failed')
          };
      if (!result.ok) result.errorSource = agentConnectionFailureSource(result.error);
    } else {
      result = await checkApiConnection();
    }

    if (isAgent && providerId === 'grok-build' && elements.grokBuildCompatibility) {
      // markExact() gives the result a live key, which takes over from the static
      // data-i18n key of the idle hint, so a later language change rewrites it.
      if (result.ok) {
        fsbUiSet(elements.grokBuildCompatibility, 'Verified: Grok protocol, isolation, and cached OAuth checks passed without sending a prompt.');
      } else if (result.error) {
        fsbUiSet(elements.grokBuildCompatibility, 'Compatibility check failed: $ERROR$', { error: result.errorSource || result.error });
      } else {
        fsbUiSet(elements.grokBuildCompatibility, 'Compatibility check failed: installation, version, isolation, ACP, or cached OAuth could not be verified.');
      }
    }

    elements.testResults.innerHTML = `
      <h4>${fsbUiHtml('Connection Test')}</h4>
      <div class="test-result-item">
        <strong>${fsbUiHtml('Provider:')}</strong> ${escapeHtml(providerName)}
      </div>
      <div class="test-result-item">
        <strong>${fsbUiHtml('Status:')}</strong> ${fsbUiHtml(result.ok ? 'Success' : 'Failed')}
      </div>
      ${result.model ? `<div class="test-result-item"><strong>${fsbUiHtml('Model:')}</strong> ${escapeHtml(result.model)}</div>` : ''}
      ${Number.isFinite(result.responseTime) ? `<div class="test-result-item"><strong>${fsbUiHtml('Response Time:')}</strong> ${fsbUiHtml('$MS$ ms', { ms: result.responseTime })}</div>` : ''}
      ${result.error ? `<div class="test-result-item error"><strong>${fsbUiHtml('Error:')}</strong> ${result.errorSource ? fsbUiHtml(result.errorSource.english, result.errorSource.subs) : escapeHtml(result.error)}</div>` : ''}
    `;

    elements.testResults.classList.add('show');
    if (result.ok) {
      if (elements.apiStatusCard) elements.apiStatusCard.style.display = 'none';
    } else if (result.errorSource && result.errorSource.subs) {
      updateApiStatusCard('disconnected', 'Connection Failed', result.errorSource.english, result.errorSource.subs);
    } else if (result.errorSource) {
      updateApiStatusCard('disconnected', 'Connection Failed', result.errorSource.english);
    } else {
      updateApiStatusCard('disconnected', 'Connection Failed', result.error || 'Test failed');
    }
    addLog(result.ok ? 'info' : 'error', `Connection test ${result.ok ? 'passed' : 'failed'} for ${providerId}`);

  } catch (error) {
    elements.testResults.innerHTML = `
      <h4>${fsbUiHtml('Connection Test')}</h4>
      <div class="test-result-item error">
        <strong>${fsbUiHtml('Error:')}</strong> ${escapeHtml(error.message)}
      </div>
    `;
    elements.testResults.classList.add('show');
    addLog('error', `Connection test error: ${error.message}`);
    updateApiStatusCard('disconnected', 'Connection Error', error.message);
  } finally {
    elements.fullApiTest.disabled = false;
    elements.fullApiTest.innerHTML = '<i class="fas fa-plug"></i> <span data-i18n="panel_c02977b07e">'
      + escapeHtml((globalThis.fsbUiLocale && fsbUiLocale.line) ? fsbUiLocale.line('Test Connection') : 'Test Connection') + '</span>';
  }
}

// Theme mode: 'system' | 'dark' | 'light', persisted under the same
// localStorage key the old binary toggle used. 'system' resolves live from
// the OS via matchMedia instead of hardening into 'light'/'dark' on first run.
let _systemThemeMediaQuery = null;
let _systemThemeChangeHandler = null;

function resolveEffectiveTheme(preference) {
  if (preference === 'system') {
    return (typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
  }
  return preference;
}

function renderThemeModeToggle(preference) {
  const tg = elements.themeModeToggle;
  if (!tg) return;
  const btns = tg.querySelectorAll('.detail-btn[data-theme-mode]');
  btns.forEach((btn) => {
    const active = btn.dataset.themeMode === preference;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-checked', active ? 'true' : 'false');
  });
}

function updateSystemThemeListener(preference) {
  if (_systemThemeMediaQuery) {
    _systemThemeMediaQuery.removeEventListener('change', _systemThemeChangeHandler);
    _systemThemeMediaQuery = null;
    _systemThemeChangeHandler = null;
  }
  if (preference === 'system' && typeof window !== 'undefined' && window.matchMedia) {
    _systemThemeMediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    // The toolbar icon follows System too, so the new resolved theme is copied.
    _systemThemeChangeHandler = () => {
      applyTheme('system');
      mirrorThemePreference('system');
    };
    _systemThemeMediaQuery.addEventListener('change', _systemThemeChangeHandler);
  }
}

function applyTheme(preference) {
  const effective = resolveEffectiveTheme(preference);
  document.documentElement.setAttribute('data-theme', effective);
  renderThemeModeToggle(preference);
  // No-ops naturally on the initial load's applyTheme() call, since the chart
  // isn't created until analytics.initPromise resolves, later in startup.
  if (window.analytics && window.analytics.chart) {
    window.analytics.updateChartTheme();
  }
}

// The toolbar icon is drawn by the service worker, which cannot read this page's
// localStorage or the OS theme, so the preference and the theme it resolves to
// here are copied where it can. utils/action-icon.js follows the resolved theme,
// which is how System follows the OS. The message then tells the worker to read
// them, because a storage event alone did not move the icon on Safari. Repeating
// this on every load costs little: the worker repaints nothing when the tile it
// reads is already on screen.
function mirrorThemePreference(preference) {
  try {
    const result = chrome.storage.local.set({
      fsbThemePreference: preference,
      fsbThemeEffective: resolveEffectiveTheme(preference)
    });
    Promise.resolve(result)
      .then(() => chrome.runtime.sendMessage({ action: 'fsbToolbarThemeChanged' }))
      .catch(() => {});
  } catch (_e) { /* the icon keeps its tile */ }
}

function setThemePreference(preference) {
  localStorage.setItem('fsb-theme', preference);
  mirrorThemePreference(preference);
  applyTheme(preference);
  updateSystemThemeListener(preference);
}

function setupTheme() {
  let preference = localStorage.getItem('fsb-theme');
  if (!['system', 'dark', 'light'].includes(preference)) {
    preference = 'system';
  }
  setThemePreference(preference);
}

function initializeLogs() {
  addLog('info', 'FSB Control Panel loaded successfully');
}

function addLog(level, message) {
  const timestamp = new Date().toLocaleTimeString();
  const logEntry = { timestamp, level, message };
  
  statsData.logs.unshift(logEntry);
  
  // Limit log history
  if (statsData.logs.length > 1000) {
    statsData.logs = statsData.logs.slice(0, 1000);
  }
  
  updateLogsDisplay();
}

function updateLogsDisplay() {
  if (!elements.logsDisplay) return;
  
  const levelFilter = elements.logLevel?.value || 'all';
  const filteredLogs = statsData.logs.filter(log => {
    if (levelFilter === 'all') return true;
    if (levelFilter === 'error') return log.level === 'error';
    if (levelFilter === 'warn') return ['error', 'warn'].includes(log.level);
    if (levelFilter === 'info') return ['error', 'warn', 'info'].includes(log.level);
    return true;
  });
  
  elements.logsDisplay.innerHTML = filteredLogs.slice(0, 100).map(log => `
    <div class="log-entry ${escapeHtml(log.level)}">
      <span class="log-time">${escapeHtml(log.timestamp)}</span>
      <span class="log-level">${escapeHtml(log.level.toUpperCase())}</span>
      <span class="log-message">${escapeHtml(log.message)}</span>
    </div>
  `).join('');
}

function clearLogs() {
  statsData.logs = [];
  updateLogsDisplay();
  addLog('info', 'Logs cleared');
  showToast('Logs cleared', 'info');
}

function exportLogs() {
  const logsText = statsData.logs.map(log => 
    `[${log.timestamp}] ${log.level.toUpperCase()}: ${log.message}`
  ).join('\n');
  
  const blob = new Blob([logsText], { type: 'text/plain' });
  const url = URL.createObjectURL(blob);
  
  const a = document.createElement('a');
  a.href = url;
  a.download = `fsb-logs-${new Date().toISOString().split('T')[0]}.txt`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  
  showToast('Logs exported successfully', 'success');
  addLog('info', 'Logs exported to file');
}

function filterLogs() {
  updateLogsDisplay();
}

// ============================================================================
// Phase 30 (GOV-07/GOV-08, D-13/D-14): Consent & Audit section render + actions.
//
// The UI is the user's control surface over the consent spine (Plans 02/03). It
// is the ONLY surface that mutates consent from user intent; the GATE
// (background.js, wrapping FsbCapabilityRouter.invoke) remains the authoritative
// enforcement. Sensitive is informational for capability invokes under the
// opt-out posture; the network-capture discovery path keeps its own sensitive
// confirmation. Denylisted origins are rendered non-enableable.
// ============================================================================

let _consentAuditDebounceHandle = null;

function scheduleRenderConsentAudit() {
  // 100ms debounce (mirror the cap-counter scheduleRefresh) so a burst of audit
  // appends during an automation run collapses to a single re-render.
  if (_consentAuditDebounceHandle !== null) {
    clearTimeout(_consentAuditDebounceHandle);
  }
  _consentAuditDebounceHandle = setTimeout(() => {
    _consentAuditDebounceHandle = null;
    renderConsentAudit();
  }, 100);
}

// renderConsentAudit() -- reads the consent envelope + the redacted audit ring
// and (re)paints the per-origin list + the audit table. Best-effort: a store
// hiccup must never throw into the options page (it degrades to the empty state).
function renderConsentAudit() {
  // Only paint when the section exists in the DOM.
  if (!elements.consentOriginList && !elements.auditLogBody) return;

  const consentStore = (typeof globalThis !== 'undefined') ? globalThis.FsbConsentPolicyStore : null;
  const auditStore = (typeof globalThis !== 'undefined') ? globalThis.FsbAuditLog : null;

  // One fetch feeds the per-origin list, the audit table AND the pending
  // requests card (which needs envelope + entries together to decide what is
  // still awaiting a user decision). Per-source catch so one store hiccup
  // degrades that renderer only, never throws into the options page.
  const envelopeP = (consentStore && typeof consentStore.readPolicies === 'function')
    ? Promise.resolve(consentStore.readPolicies()).catch(() => null)
    : Promise.resolve(null);
  const originsP = (auditStore && typeof auditStore.getDistinctOrigins === 'function')
    ? Promise.resolve(auditStore.getDistinctOrigins()).catch(() => [])
    : Promise.resolve([]);
  const entriesP = (auditStore && typeof auditStore.getEntries === 'function')
    ? Promise.resolve(auditStore.getEntries())
        .then((result) => (result && Array.isArray(result.entries)) ? result.entries : [])
        .catch(() => [])
    : Promise.resolve([]);
  const observationP = chrome.runtime.sendMessage({ action: 'getCapabilityObservationSettings' })
    .then(response => response?.success && Array.isArray(response.origins) ? response.origins : [])
    .catch(() => []);

  Promise.all([envelopeP, originsP, entriesP, observationP])
    .then(([envelope, auditOrigins, entries, observations]) => {
      // ---- Per-origin consent list (merged from policies + audit-seen origins) ----
      if (envelope) {
        renderConsentOriginList(envelope, auditOrigins, observations);
        renderDefaultModeToggle(envelope.defaultMode);
      }
      // ---- Audit log table ----
      renderAuditTable(entries);
      // ---- Pending requests card ----
      renderPendingRequests(envelope, entries);
    })
    .catch(() => { /* degrade silently; existing rows untouched */ });
}

// Paint the per-origin rows from the consent envelope. Applies
// FsbServiceDenylist.classify(origin) for the Sensitive/Blocked friction.
function renderConsentOriginList(envelope, auditOrigins, observations) {
  const list = elements.consentOriginList;
  const tmpl = elements.consentOriginRowTemplate;
  if (!list || !tmpl || !tmpl.content) return;

  const policies = (envelope && envelope.policies && typeof envelope.policies === 'object')
    ? envelope.policies : {};
  const defaultMode = (envelope && typeof envelope.defaultMode === 'string') ? envelope.defaultMode : 'auto';

  // Union: explicit-policy origins + audit-seen origins (so a blocked/attempted
  // site surfaces for opt-out, not only stored policies).
  const originSet = Object.create(null);
  Object.keys(policies).forEach((o) => { originSet[o] = true; });
  (Array.isArray(auditOrigins) ? auditOrigins : []).forEach((o) => {
    if (typeof o === 'string' && o) originSet[o] = true;
  });
  const observationByOrigin = new Map((observations || []).map(entry => [entry.origin, entry]));
  // A row says that FSB acted on the site. A site that could only be observed gets
  // none. One with observation on keeps its row after the audit log is cleared, so
  // that it can be switched off.
  observationByOrigin.forEach((entry, origin) => { if (entry.enabled) originSet[origin] = true; });
  const origins = Object.keys(originSet);

  // Clear previously-rendered rows (keep the empty-state node).
  const existing = list.querySelectorAll('.consent-origin-row');
  existing.forEach((node) => node.remove());

  if (origins.length === 0) {
    if (elements.consentOriginEmptyState) elements.consentOriginEmptyState.style.display = '';
    return;
  }
  if (elements.consentOriginEmptyState) elements.consentOriginEmptyState.style.display = 'none';

  const denylist = (typeof globalThis !== 'undefined') ? globalThis.FsbServiceDenylist : null;

  origins.sort();
  origins.forEach((origin) => {
    const hasExplicit = Object.prototype.hasOwnProperty.call(policies, origin);
    const policy = hasExplicit ? (policies[origin] || {}) : {};
    const mode = (typeof policy.mode === 'string') ? policy.mode : defaultMode;
    const mutating = !!policy.mutating;

    const frag = tmpl.content.cloneNode(true);
    // apply(document) does not reach <template> content, so translate the clone.
    if (globalThis.fsbUiLocale && typeof fsbUiLocale.apply === 'function') fsbUiLocale.apply(frag);
    const row = frag.querySelector('.consent-origin-row');
    if (!row) return;
    row.dataset.origin = origin;

    const nameEl = row.querySelector('.consent-origin-name');
    if (nameEl) nameEl.textContent = origin;

    const radiogroup = row.querySelector('.consent-mode-toggle');
    if (radiogroup) radiogroup.setAttribute('aria-label', fsbUiLine('Consent mode for $ORIGIN$', { origin: origin }));

    // classify() is the gate's source of truth. denied => Blocked + all controls
    // disabled; sensitive => amber badge only for capability invokes.
    let classified = { sensitive: false, denied: false };
    if (denylist && typeof denylist.classify === 'function') {
      try { classified = denylist.classify(origin) || classified; } catch (_e) { /* degrade */ }
    }

    const modeButtons = row.querySelectorAll('.detail-btn[data-mode]');
    modeButtons.forEach((btn) => {
      const isActive = btn.dataset.mode === mode;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-checked', isActive ? 'true' : 'false');
      // Denylisted: every control disabled (non-enableable).
      if (classified.denied) {
        btn.disabled = true;
        btn.setAttribute('aria-disabled', 'true');
      }
    });

    const mutInput = row.querySelector('.consent-mutating-input');
    if (mutInput) {
      mutInput.checked = mutating;
      // Mutating is meaningless when mode == Off; disabled then. Always disabled
      // for a denylisted origin.
      mutInput.disabled = classified.denied || mode === 'off';
    }
    const observation = observationByOrigin.get(origin);
    if (observation) {
      const observationToggle = row.querySelector('.consent-observation-toggle');
      const observationInput = row.querySelector('.consent-observation-input');
      if (observationToggle && observationInput) {
        observationToggle.hidden = false;
        observationInput.checked = observation.enabled;
        observationInput.disabled = !observation.enabled && mode !== 'auto';
        const stale = row.querySelector('.consent-observation-stale');
        if (stale) stale.hidden = !observation.stale;
      }
    }

    const hint = row.querySelector('.consent-origin-hint');
    const sensBadge = row.querySelector('.consent-sensitive-badge');
    const blockBadge = row.querySelector('.consent-blocked-badge');
    if (classified.denied) {
      row.classList.add('consent-origin-denied');
      row.style.opacity = '0.6';
      if (blockBadge) blockBadge.style.display = '';
      if (hint) {
        hint.style.display = '';
        hint.textContent = fsbUiLine('Automation prohibited for this origin. ')
          + (classified.reason || '');
      }
    } else if (classified.sensitive) {
      if (sensBadge) sensBadge.style.display = '';
      if (hint) {
        hint.style.display = '';
        fsbUiSet(hint, "Sensitive origin. Capability invocations can run under Auto; network-capture discovery still requires confirmation.");
      }
    }

    list.appendChild(frag);
  });
}

// Paint the global "Default for new sites" segmented control from the envelope's
// defaultMode (off/ask/auto). Best-effort: a missing toggle is a no-op.
function renderDefaultModeToggle(defaultMode) {
  const tg = elements.consentDefaultModeToggle;
  if (!tg) return;
  const mode = (typeof defaultMode === 'string' && defaultMode) ? defaultMode : 'auto';
  const btns = tg.querySelectorAll('.detail-btn[data-default-mode]');
  btns.forEach((btn) => {
    const active = btn.dataset.defaultMode === mode;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-checked', active ? 'true' : 'false');
  });
}

// Paint the redacted audit rows (newest first). Renders ONLY the seven
// whitelisted columns -- never args/tokens/cookies/bodies (GOV-06 at the UI layer;
// the ring is already redacted by audit-log.js, this is defense in depth).
function renderAuditTable(entries) {
  const body = elements.auditLogBody;
  if (!body) return;

  // Remove prior data rows (keep the empty-row node reference).
  const dataRows = body.querySelectorAll('tr.audit-entry-row');
  dataRows.forEach((node) => node.remove());

  const list = Array.isArray(entries) ? entries.slice() : [];
  if (list.length === 0) {
    if (elements.auditLogEmptyRow) elements.auditLogEmptyRow.style.display = '';
    return;
  }
  if (elements.auditLogEmptyRow) elements.auditLogEmptyRow.style.display = 'none';

  // Newest first.
  list.reverse();
  list.forEach((entry) => {
    if (!entry || typeof entry !== 'object') return;
    const tr = document.createElement('tr');
    tr.className = 'log-entry audit-entry-row';
    const outcome = String(entry.outcome || '');
    // Failed-outcome rows get the error tint (mirror .log-entry.error).
    if (/fail|error|block|deny|denied/i.test(outcome)) {
      tr.classList.add('error');
    }
    const ts = (typeof entry.ts === 'number') ? new Date(entry.ts).toLocaleString() : '';
    // STRICT whitelist: only these seven fields are ever read off the entry.
    const cells = [
      ts,
      String(entry.origin || ''),
      String(entry.slug || ''),
      String(entry.method || ''),
      String(entry.sideEffectClass || ''),
      String(entry.consentDecision || ''),
      outcome
    ];
    cells.forEach((value) => {
      const td = document.createElement('td');
      td.textContent = value;   // textContent, never innerHTML -- no injection
      tr.appendChild(td);
    });
    body.appendChild(tr);
  });
}

// Export the redacted audit ring as JSON (mirror exportLogs / diagnostics export).
function exportAuditLog() {
  const auditStore = (typeof globalThis !== 'undefined') ? globalThis.FsbAuditLog : null;
  if (!auditStore || typeof auditStore.getEntries !== 'function') {
    showToast('Audit log unavailable', 'error');
    return;
  }
  Promise.resolve(auditStore.getEntries()).then((result) => {
    const entries = (result && Array.isArray(result.entries)) ? result.entries : [];
    const json = JSON.stringify({ exportedAt: Date.now(), entries: entries }, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `fsb-audit-log-${new Date().toISOString().split('T')[0]}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('Audit log exported', 'success');
  }).catch(() => {
    showToast('Audit log export failed', 'error');
  });
}

// Clear the audit ring after a destructive confirm (mirror clearLogs but guarded).
function clearAuditLog() {
  const confirmed = (typeof window !== 'undefined' && typeof window.confirm === 'function')
    ? window.confirm(fsbUiLine('Clear audit log: This permanently deletes all local audit entries. Export first if you want a copy. Continue?'))
    : true;
  if (!confirmed) return;
  const auditStore = (typeof globalThis !== 'undefined') ? globalThis.FsbAuditLog : null;
  if (!auditStore || typeof auditStore.getEntries !== 'function') {
    showToast('Audit log unavailable', 'error');
    return;
  }
  Promise.resolve(auditStore.getEntries({ clear: true })).then(() => {
    renderAuditTable([]);
    showToast('Audit log cleared', 'warning');
  }).catch(() => {
    showToast('Could not clear audit log', 'error');
  });
}

// Origins dismissed via Deny this PAGE SESSION. Deny is deliberately
// dismiss-only (no policy write -- a durable Off lives in the per-origin list
// above); a reload brings the row back since the underlying audit entry still
// awaits a decision.
const _dismissedPendingOrigins = new Set();

// Paint the Pending Requests card from the audit ring + the live consent
// envelope (both already fetched by renderConsentAudit). An entry is pending
// when its blocked outcome is still unresolved under the CURRENT policy:
//   'ask'               -> origin's effective mode is still 'ask'
//   'mutating_required' -> origin is 'auto' without the mutating opt-in
// Denylist-'blocked' and 'off' decisions are never pending (non-grantable /
// user already opted out). Deduped per origin: a mutating-scope entry outranks
// read, a newer entry wins for display. Grant/Deny wiring is the delegated
// click handler in setupEventListeners; data-scope must be 'mutating'|'read'
// because grantPendingRequest keys setOriginMutating off scope === 'mutating'.
function renderPendingRequests(envelope, entries) {
  const list = elements.pendingRequestList;
  const tmpl = elements.pendingRequestRowTemplate;
  if (!list || !tmpl || !tmpl.content) return;

  const store = (typeof globalThis !== 'undefined') ? globalThis.FsbConsentPolicyStore : null;
  const canEvaluate = !!(envelope && store && typeof store.getConsentForOrigin === 'function');

  // origin -> { entry, scope }; ring is oldest -> newest, so a later entry
  // replaces unless it would downgrade a mutating row to read.
  const pendingByOrigin = Object.create(null);
  if (canEvaluate && Array.isArray(entries)) {
    entries.forEach((entry) => {
      if (!entry || typeof entry !== 'object') return;
      if (entry.outcome !== 'blocked') return;
      const origin = (typeof entry.origin === 'string') ? entry.origin : '';
      if (!origin || _dismissedPendingOrigins.has(origin)) return;

      const decision = String(entry.consentDecision || '');
      const consent = store.getConsentForOrigin(envelope, origin);
      const stillPending =
        (decision === 'ask' && consent.mode === 'ask')
        || (decision === 'mutating_required' && consent.mode === 'auto' && !consent.mutating);
      if (!stillPending) return;

      const scope = (entry.sideEffectClass && entry.sideEffectClass !== 'read') ? 'mutating' : 'read';
      const existing = pendingByOrigin[origin];
      if (!existing || !(existing.scope === 'mutating' && scope === 'read')) {
        pendingByOrigin[origin] = { entry: entry, scope: scope };
      }
    });
  }

  // Clear previously-rendered rows (keep the empty-state node) -- mirror
  // renderConsentOriginList.
  const existingRows = list.querySelectorAll('.pending-request-row');
  existingRows.forEach((node) => node.remove());

  Object.keys(pendingByOrigin).sort().forEach((origin) => {
    const pending = pendingByOrigin[origin];
    const frag = tmpl.content.cloneNode(true);
    if (globalThis.fsbUiLocale && typeof fsbUiLocale.apply === 'function') fsbUiLocale.apply(frag);
    const row = frag.querySelector('.pending-request-row');
    if (!row) return;
    row.dataset.origin = origin;
    row.dataset.scope = pending.scope;

    const originEl = row.querySelector('.pending-request-origin');
    if (originEl) originEl.textContent = origin;

    const metaEl = row.querySelector('.pending-request-meta');
    if (metaEl) {
      // Same timestamp treatment as renderAuditTable (toLocaleString).
      const ts = (typeof pending.entry.ts === 'number') ? new Date(pending.entry.ts).toLocaleString() : '';
      metaEl.textContent = String(pending.entry.slug || '') + (ts ? ' - ' + ts : '');
    }

    if (pending.scope === 'mutating') {
      const badge = row.querySelector('.pending-write-badge');
      if (badge) badge.style.display = '';
    }

    list.appendChild(frag);
  });

  updatePendingCount();
}

// Grant a pending request: write consent for that EXACT origin/scope only
// (T-30-16 -- never a global enable), remove the row, surface a toast.
//
// Grant classifies the origin first via FsbServiceDenylist.classify:
//   - DENIED origin -> refuse the grant outright (the gate blocks it anyway;
//                      writing any mode would be a dishonest stored policy).
//   - otherwise     -> grant 'auto', including sensitive non-denied origins. The
//                      invoke gate allows sensitive origins under Auto; discovery
//                      keeps its separate sensitive-confirm path.
function grantPendingRequest(row) {
  if (!row || !row.dataset) return;
  const origin = row.dataset.origin || '';
  const scope = row.dataset.scope || '';
  if (!origin) return;

  const denylist = (typeof globalThis !== 'undefined') ? globalThis.FsbServiceDenylist : null;
  let cls = { denied: false, sensitive: false };
  if (denylist && typeof denylist.classify === 'function') {
    try { cls = denylist.classify(origin) || cls; } catch (_e) { /* degrade to non-denied/non-sensitive */ }
  }
  if (cls.denied) {
    // A denied origin can never be granted -- the gate blocks it regardless.
    showToast('This origin is blocked from automation', 'error');
    return;
  }
  const grantMode = 'auto';

  const store = (typeof globalThis !== 'undefined') ? globalThis.FsbConsentPolicyStore : null;
  if (store && typeof store.setOriginMode === 'function') {
    const writes = [store.setOriginMode(origin, grantMode)];
    // Retain the legacy mutating flag as compatibility metadata; under the
    // opt-out posture the invoke gate allows writes whenever the origin is Auto.
    if (scope === 'mutating' && grantMode === 'auto' && typeof store.setOriginMutating === 'function') {
      writes.push(store.setOriginMutating(origin, true));
    }
    Promise.all(writes.map((p) => Promise.resolve(p))).then(() => {
      row.remove();
      updatePendingCount();
      scheduleRenderConsentAudit();
      showToast(cls.sensitive ? 'Access granted (sensitive origin)' : 'Access granted', 'success');
    });
  } else {
    row.remove();
    updatePendingCount();
    showToast('Access granted', 'success');
  }
}

// Deny a pending request: remove the row WITHOUT granting. Dismiss-only for
// this page session (recorded so re-renders don't resurrect the row).
function denyPendingRequest(row) {
  if (!row) return;
  const origin = (row.dataset && row.dataset.origin) ? row.dataset.origin : '';
  if (origin) _dismissedPendingOrigins.add(origin);
  row.remove();
  updatePendingCount();
  showToast('Request denied', 'warning');
}

// Refresh the "N pending" count pill + the empty-state from the live row count.
function updatePendingCount() {
  const list = elements.pendingRequestList;
  if (!list) return;
  const count = list.querySelectorAll('.pending-request-row').length;
  if (elements.pendingRequestCount) {
    if (count > 0) {
      fsbUiSet(elements.pendingRequestCount, '$COUNT$ pending', { count });
      elements.pendingRequestCount.style.display = '';
    } else {
      elements.pendingRequestCount.style.display = 'none';
    }
  }
  if (elements.pendingRequestEmptyState) {
    elements.pendingRequestEmptyState.style.display = count > 0 ? 'none' : '';
  }
}

let _toastTimer = null;
function showToast(message, type = 'info') {
  if (!elements.statusToast) return;

  // Duration varies by severity
  const durations = { success: 2000, info: 3000, warning: 4000, error: 6000 };
  const duration = durations[type] || 3000;

  // Clear any pending dismiss timer
  if (_toastTimer) clearTimeout(_toastTimer);

  // Build toast content with dismiss button
  elements.statusToast.innerHTML = '';
  const textSpan = document.createElement('span');
  textSpan.className = 'toast-text';
  if (globalThis.fsbUiLocale && typeof fsbUiLocale.markExact === 'function') fsbUiLocale.markExact(textSpan, message);
  else textSpan.textContent = message;
  const dismissBtn = document.createElement('button');
  dismissBtn.className = 'toast-dismiss';
  dismissBtn.textContent = 'X';
  dismissBtn.addEventListener('click', () => {
    if (_toastTimer) clearTimeout(_toastTimer);
    elements.statusToast.classList.remove('show');
  });
  elements.statusToast.appendChild(textSpan);
  elements.statusToast.appendChild(dismissBtn);

  elements.statusToast.className = `status-toast ${type}`;
  elements.statusToast.classList.add('show');

  _toastTimer = setTimeout(() => {
    elements.statusToast.classList.remove('show');
  }, duration);
}

function handleKeyboardShortcuts(e) {
  // Ctrl/Cmd + S to save
  if ((e.ctrlKey || e.metaKey) && e.key === 's') {
    e.preventDefault();
    if (dashboardState.hasUnsavedChanges) {
      saveSettings();
    }
  }
  
  // Escape to discard changes
  if (e.key === 'Escape' && dashboardState.hasUnsavedChanges) {
    discardChanges();
  }
  
  // Ctrl/Cmd + T to test the selected API or agent provider
  if ((e.ctrlKey || e.metaKey) && e.key === 't') {
    e.preventDefault();
    runFullApiTest();
  }
}

// Debug Functions
async function testTokenTracking() {
  if (!analytics) {
    showDebugOutput('Analytics not initialized');
    return;
  }

  showDebugOutput('Testing token tracking...');

  // Test with fake data
  const testData = {
    model: 'grok-4-1-fast',
    inputTokens: 150,
    outputTokens: 75,
    success: true
  };
  
  try {
    await analytics.trackUsage(testData.model, testData.inputTokens, testData.outputTokens, testData.success);
    
    // Show current stats
    const stats = analytics.getStats('24h');
    showDebugOutput(`Test tracking completed!\n\nCurrent Stats:\n${JSON.stringify(stats, null, 2)}`);
    
    // Force chart and dashboard update
    if (analytics.chart) {
      const timeRange = document.getElementById('chartTimeRange')?.value || '24h';
      analytics.updateChart(timeRange);
      analytics.updateDashboardWithTimeRange(timeRange);
      loadDashboardCostBreakdown();
    }
  } catch (error) {
    showDebugOutput(`Error: ${error.message}`);
  }
}

async function viewStorageData() {
  try {
    const result = await chrome.storage.local.get(['fsbUsageData', 'fsbCurrentModel']);
    showDebugOutput(`Storage Data:\n${JSON.stringify(result, null, 2)}`);
  } catch (error) {
    showDebugOutput(`Error: ${error.message}`);
  }
}

async function clearAnalyticsData() {
  if (confirm(fsbUiLine('Are you sure you want to clear all analytics data? This cannot be undone.'))) {
    try {
      await chrome.storage.local.remove(['fsbUsageData', 'fsbCurrentModel']);
      if (analytics) {
        analytics.usageData = [];
        analytics.currentModel = 'grok-4-1-fast';
        analytics.updateDashboard();
        loadDashboardCostBreakdown();
        analytics.updateChart('24h');
      }
      showDebugOutput('Analytics data cleared successfully');
      showToast('Analytics data cleared', 'success');
    } catch (error) {
      showDebugOutput(`Error: ${error.message}`);
    }
  }
}

async function exportAnalyticsData() {
  try {
    const result = await chrome.storage.local.get(['fsbUsageData', 'fsbCurrentModel']);
    const blob = new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    
    const a = document.createElement('a');
    a.href = url;
    a.download = `fsb-analytics-data-${new Date().toISOString().split('T')[0]}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    
    showDebugOutput('Analytics data exported successfully');
    showToast('Analytics data exported', 'success');
  } catch (error) {
    showDebugOutput(`Error: ${error.message}`);
  }
}

function showDebugOutput(content) {
  const debugOutput = document.getElementById('debugOutput');
  const debugContent = document.getElementById('debugContent');
  
  if (debugOutput && debugContent) {
    debugContent.textContent = content;
    debugOutput.style.display = 'block';
  }
}

// ==========================================
// Session History Functions
// ==========================================

// Current session being viewed
let currentViewingSession = null;

// Session replay state
let currentReplayData = null;
let currentStepIndex = 0;
let sessionListLoadVersion = 0;
let sessionRecordingPreviews;

function journalDescriptorPreview(descriptor) {
  if (!descriptor || typeof descriptor !== 'object') return null;
  if (descriptor.storage === 'inline') return descriptor.inline;
  if (typeof descriptor.preview === 'string') {
    try { return JSON.parse(descriptor.preview); } catch (_error) { return descriptor.preview; }
  }
  return descriptor.storage === 'omitted'
    ? { omitted: true, reason: descriptor.reason || 'unavailable', sha256: descriptor.sha256 || null }
    : null;
}

function hydrateJournalSessionDetail(detail) {
  const session = { ...(detail?.session || {}) };
  const events = Array.isArray(detail?.events) ? detail.events : [];
  session.iterationCount = session.actionCount || 0;
  session._journalEvents = events;
  session.logs = events.map((event) => {
    const metadata = event.metadata || {};
    const tool = metadata.tool || event.kind;
    return {
      timestamp: event.timestamp,
      level: metadata.success === false ? 'warn' : 'info',
      message: event.kind === 'tool.call' ? `MCP ${tool}` : event.kind,
      data: event.kind === 'tool.call' ? {
        logType: 'actionExec',
        tool,
        phase: metadata.route || 'recorded',
        action: { tool, params: journalDescriptorPreview(metadata.request) },
        result: journalDescriptorPreview(metadata.result),
        logicalTab: metadata.logicalTab || 'primary'
      } : { logType: 'serviceWorker', event: event.kind }
    };
  });
  session.actionHistory = events.filter(event => event.kind === 'tool.call').map((event) => ({
    tool: event.metadata?.tool || '',
    params: journalDescriptorPreview(event.metadata?.request),
    result: journalDescriptorPreview(event.metadata?.result),
    timestamp: Date.parse(event.timestamp),
    logicalTab: event.metadata?.logicalTab || 'primary'
  }));
  session._journalHasMore = detail?.hasMore === true;
  session._journalNextSequence = Number.isFinite(detail?.nextSequence) ? detail.nextSequence : null;
  return session;
}

async function loadSessionDetail(sessionId, afterSequence = -1) {
  const response = await chrome.runtime.sendMessage({
    action: 'getSessionDetail',
    sessionId,
    afterSequence,
    limit: 500
  });
  if (!response?.success || !response.session) return null;
  return response.legacy ? response.session : hydrateJournalSessionDetail(response);
}

function sessionExportFilename(sessionId, format) {
  const uniqueId = String(sessionId || '')
    .replace(/^session_/, '')
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'unknown';
  return `fsb-session-${uniqueId}.${format === 'text' ? 'txt' : 'json'}`;
}

function journalExportPickerOptions(sessionId, format) {
  const text = format === 'text';
  return {
    suggestedName: sessionExportFilename(sessionId, format),
    types: [{
      description: text ? 'Text report' : 'JSON session data',
      accept: { [text ? 'text/plain' : 'application/json']: [text ? '.txt' : '.json'] }
    }]
  };
}

async function saveJournalSessionExport(sessionId, format) {
  if (typeof window.showSaveFilePicker !== 'function') {
    const error = new Error('Streaming session export requires a browser with Save As support');
    error.code = 'session_export_picker_unsupported';
    throw error;
  }
  const transport = globalThis.FsbMcpSessionExportPort;
  if (!transport || typeof transport.streamExportToWritable !== 'function') {
    const error = new Error('Session export transport is unavailable');
    error.code = 'session_export_unavailable';
    throw error;
  }

  let fileHandle;
  try {
    // Invoke the picker before any other asynchronous work so Chrome retains
    // the click's transient user activation.
    fileHandle = await window.showSaveFilePicker(journalExportPickerOptions(sessionId, format));
  } catch (error) {
    if (error?.name === 'AbortError') return { cancelled: true };
    throw error;
  }

  let writable = null;
  try {
    writable = await fileHandle.createWritable();
    const result = await transport.streamExportToWritable({
      connect: () => chrome.runtime.connect({ name: 'fsb-session-export-v2' }),
      sessionId,
      format,
      writable
    });
    await writable.close();
    return { cancelled: false, chunks: result.chunks };
  } catch (error) {
    if (writable && typeof writable.abort === 'function') {
      try { await writable.abort(); } catch (_abortError) { /* preserve the export failure */ }
    }
    throw error;
  }
}

/**
 * Initialize session history UI and event listeners
 */
function initializeSessionHistory() {
  // Top-level control buttons
  const refreshBtn = document.getElementById('refreshSessions');
  const clearAllBtn = document.getElementById('clearAllSessions');

  if (refreshBtn) {
    refreshBtn.addEventListener('click', loadSessionList);
  }

  if (clearAllBtn) {
    clearAllBtn.addEventListener('click', clearAllSessions);
  }

  // Event delegation on session list for all item/button clicks
  const sessionList = document.getElementById('sessionList');
  if (sessionList) {
    globalThis.fsbUiLocale?.onChange(() => relabelSessionRecordingMetadata(sessionList));
    sessionList.addEventListener('click', (e) => {
      const actionBtn = e.target.closest('.session-action-btn');
      const sessionItem = e.target.closest('.session-item');
      if (!sessionItem) return;
      const sessionId = sessionItem.dataset.sessionId;

      if (actionBtn) {
        e.stopPropagation();
        const action = actionBtn.dataset.action;
        if (action === 'view') viewSession(sessionId);
        else if (action === 'watch') openRecordingPlayer(sessionId);
        else if (action === 'download') downloadSessionLogs(sessionId, sessionItem.dataset.storageBackend);
        else if (action === 'delete') deleteSession(sessionId);
      } else {
        viewSession(sessionId);
      }
    });
  }
}

async function loadSessionRecordings(index) {
  const store = globalThis.FsbPageRecordingStore;
  const lib = globalThis.FsbRecordingPlayerLib;
  if (store && lib) {
    try {
      const rows = lib.newestPerSession(await store.listRecordings());
      return new Map(Array.from(rows, ([sessionId, row]) => {
        const live = row.status === store.STATUS_RECORDING;
        return [sessionId, {
          id: row.id,
          startedAt: row.startedAt,
          durationMs: live ? null : lib.recordingDuration(row),
          bytes: row.bytes,
          live
        }];
      }));
    } catch (_error) {
      // The mirrored index can still identify recordings if IndexedDB is unavailable.
    }
  }

  const recordings = new Map();
  for (const [sessionId, summary] of Object.entries(index || {})) {
    if (typeof summary?.recordingId !== 'string' || !summary.recordingId) continue;
    recordings.set(sessionId, {
      id: summary.recordingId,
      startedAt: summary.startedAt,
      durationMs: summary.durationMs,
      live: summary.state === 'recording'
    });
  }
  return recordings;
}

function sessionRecordingDate(timestamp, language) {
  if (!Number.isFinite(timestamp)) return '';
  const date = new Date(timestamp);
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'medium' }).format(date)
    : '';
}

function renderSessionRecordingMetadata(recording) {
  const lib = globalThis.FsbRecordingPlayerLib;
  const language = globalThis.fsbUiLocale?.current();
  const when = sessionRecordingDate(recording.startedAt, language);
  const size = lib && Number.isFinite(recording.bytes) && recording.bytes >= 0
    ? lib.formatSize(recording.bytes, language) : '';
  const duration = recording.live ? fsbUiHtml('Recording')
    : lib && Number.isFinite(recording.durationMs)
      ? fsbUiHtml('Duration $DURATION$', { duration: lib.clock(recording.durationMs) }) : '';

  return `
    ${when ? `<span><i class="fas fa-clock" aria-hidden="true"></i><span data-recording-started-at="${recording.startedAt}">${fsbUiHtml('Recorded $WHEN$', { when })}</span></span>` : ''}
    ${duration ? `<span><i class="fas fa-hourglass-half" aria-hidden="true"></i>${duration}</span>` : ''}
    ${size ? `<span><i class="fas fa-database" aria-hidden="true"></i><span data-recording-bytes="${recording.bytes}">${fsbUiHtml('Size $SIZE$', { size })}</span></span>` : ''}
  `;
}

function relabelSessionRecordingMetadata(sessionList) {
  const language = globalThis.fsbUiLocale?.current();
  const lib = globalThis.FsbRecordingPlayerLib;
  for (const node of sessionList.querySelectorAll('[data-recording-started-at]')) {
    const when = sessionRecordingDate(Number(node.dataset.recordingStartedAt), language);
    node.innerHTML = fsbUiHtml('Recorded $WHEN$', { when });
  }
  if (!lib) return;
  for (const node of sessionList.querySelectorAll('[data-recording-bytes]')) {
    const size = lib.formatSize(Number(node.dataset.recordingBytes), language);
    node.innerHTML = fsbUiHtml('Size $SIZE$', { size });
  }
}

function observeSessionRecordingPreviews(sessionList) {
  const factory = globalThis.FsbRecordingPreview;
  const store = globalThis.FsbPageRecordingStore;
  if (!factory || !store) return;
  const posters = sessionList.querySelectorAll('.session-recording-preview');
  if (!posters.length) return;

  try {
    sessionRecordingPreviews ||= factory.create({ store });
    for (const poster of posters) {
      sessionRecordingPreviews.observe({
        id: poster.dataset.recordingId,
        poster,
        mirror: poster.querySelector('.session-recording-mirror')
      });
    }
  } catch (_error) {
    // History and Watch still work if the thumbnail renderer cannot initialize.
    sessionRecordingPreviews?.clear();
    sessionRecordingPreviews = null;
  }
}

/**
 * Load and display the list of saved sessions
 */
async function loadSessionList() {
  const sessionList = document.getElementById('sessionList');
  if (!sessionList) return;
  const loadVersion = ++sessionListLoadVersion;

  try {
    const stored = await chrome.storage.local.get(['fsbSessionIndex', 'fsbPageRecordingIndex']);
    if (loadVersion !== sessionListLoadVersion) return;
    const sessions = Array.isArray(stored.fsbSessionIndex) ? stored.fsbSessionIndex : [];
    const recordings = sessions.length ? await loadSessionRecordings(stored.fsbPageRecordingIndex) : new Map();
    if (loadVersion !== sessionListLoadVersion) return;
    sessionRecordingPreviews?.clear();

    if (sessions.length === 0) {
      sessionList.innerHTML = `
        <div class="session-empty-state">
          <i class="fas fa-inbox"></i>
          <p>${fsbUiHtml('No sessions recorded yet. Run an automation task to see session logs here.')}</p>
        </div>
      `;
      return;
    }

    sessionList.innerHTML = sessions.map(session => {
      const recording = recordings.get(session.id);
      return `
      <div class="session-item${recording ? ' session-item--recorded' : ''}" data-session-id="${fsbUiEscape(session.id)}" data-storage-backend="${session.storageBackend === 'journal-v2' ? 'journal-v2' : 'legacy-v1'}">
        ${recording ? `<div class="session-recording-preview" data-recording-id="${fsbUiEscape(recording.id)}">
          <span class="session-recording-mirror" inert aria-hidden="true"></span>
          <button type="button" class="session-action-btn watch session-recording-play" data-action="watch" ${fsbUiTitle('Watch session')}>
            <i class="fas fa-play" aria-hidden="true"></i>
            <span class="visually-hidden">${fsbUiHtml('Watch session')}</span>
          </button>
        </div>` : ''}
        <div class="session-item-info">
          <div class="session-item-task">${session.task ? escapeHtml(session.task) : fsbUiHtml('Unknown task')}</div>
          <div class="session-item-meta${recording ? ' session-recording-meta' : ''}">
            ${recording ? renderSessionRecordingMetadata(recording)
              : `<span><i class="fas fa-clock"></i> ${formatSessionDate(session.startTime)}</span>`}
            <span><i class="fas fa-play-circle"></i> ${fsbUiHtml('$COUNT$ actions', { count: session.actionCount || 0 })}</span>
            ${recording ? '' : `<span><i class="fas fa-hourglass-half"></i> ${formatSessionDuration(session.startTime, session.endTime)}</span>`}
            ${session.mode === 'mcp-agent'
              ? `<span class="session-source-badge mcp">MCP · ${escapeHtml(session.mcpClient || 'Agent')}</span>`
              : `<span class="session-source-badge">${fsbUiHtml('Autopilot')}</span>`}
          </div>
        </div>
        <div class="session-item-status">
          <span class="session-status-badge ${session.status}">${session.status}</span>
        </div>
        <div class="session-item-actions">
          <button class="session-action-btn view" data-action="view" ${fsbUiTitle('View logs')}>
            <i class="fas fa-eye"></i>
          </button>
          <button class="session-action-btn download" data-action="download" ${fsbUiTitle('Download logs')}>
            <i class="fas fa-download"></i>
          </button>
          <button class="session-action-btn delete" data-action="delete" ${fsbUiTitle('Delete session')}>
            <i class="fas fa-trash"></i>
          </button>
        </div>
      </div>
      `;
    }).join('');

    observeSessionRecordingPreviews(sessionList);

    addLog('info', `Loaded ${sessions.length} sessions`);

  } catch (error) {
    if (loadVersion !== sessionListLoadVersion) return;
    sessionRecordingPreviews?.clear();
    console.error('Failed to load session list:', error);
    sessionList.innerHTML = `
      <div class="session-empty-state">
        <i class="fas fa-exclamation-triangle"></i>
        <p>${fsbUiHtml('Failed to load sessions: $ERROR$', { error: error.message })}</p>
      </div>
    `;
  }
}

// Look-only playback of a session's page recording opens in its own tab, in
// the same player the bar's conversation card opens.
function openRecordingPlayer(sessionId) {
  const url = chrome.runtime.getURL('ui/recording-player.html?session=' + encodeURIComponent(sessionId) + '&autoplay=1');
  chrome.tabs.create({ url, active: true });
}

/**
 * View a specific session's details and logs
 * @param {string} sessionId - The session ID to view
 */
async function viewSession(sessionId) {
  const sessionList = document.getElementById('sessionList');
  if (!sessionList) return;

  const sessionItem = sessionList.querySelector(`.session-item[data-session-id="${sessionId}"]`);
  if (!sessionItem) return;

  // Toggle: if same session is already expanded, collapse it
  if (sessionItem.classList.contains('expanded')) {
    collapseSessionDetail();
    return;
  }

  // Collapse any currently expanded session first
  collapseSessionDetail();

  try {
    // V2 details are projected from IndexedDB; legacy and Autopilot rows are
    // returned through the same background API.
    const session = await loadSessionDetail(sessionId);

    if (!session) {
      showToast('Session not found', 'error');
      return;
    }

    currentViewingSession = session;

    // Mark item as expanded
    sessionItem.classList.add('expanded');

    // Create inline detail wrapper and insert after the session item
    const wrapper = document.createElement('div');
    wrapper.className = 'session-detail-wrapper';
    wrapper.innerHTML = createInlineDetailHTML(session);
    sessionItem.after(wrapper);

    // Populate logs content
    const logsEl = wrapper.querySelector('#sessionLogsContent');
    if (logsEl) {
      logsEl.textContent = formatSessionLogsForDisplay(session);
    }

    // Attach event listeners to the new inline panel
    attachInlinePanelListeners(wrapper, session);

    // Load replay data
    renderSessionReplay(sessionId);

    // Scroll expanded item into view
    sessionItem.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

    addLog('info', `Viewing session ${sessionId}`);

  } catch (error) {
    console.error('Failed to view session:', error);
    showToast('Failed to load session details', 'error');
  }
}

/**
 * Collapse any currently expanded session detail panel
 */
function collapseSessionDetail() {
  // Remove expanded class from any session item
  const expandedItem = document.querySelector('.session-item.expanded');
  if (expandedItem) {
    expandedItem.classList.remove('expanded');
  }

  // Remove the inline detail wrapper from DOM
  const wrapper = document.querySelector('.session-detail-wrapper');
  if (wrapper) {
    wrapper.remove();
  }

  currentViewingSession = null;
  currentReplayData = null;
  currentStepIndex = 0;
}

/**
 * Close the session detail panel (alias for collapseSessionDetail)
 */
function closeSessionDetail() {
  collapseSessionDetail();
}

/**
 * Create the inline detail panel HTML for a session
 * @param {Object} session - The session data object
 * @returns {string} HTML string for the inline detail panel
 */
function createInlineDetailHTML(session) {
  return `
    <div class="session-detail-panel" data-session-id="${session.id}">
      <div class="session-detail-header">
        <div class="session-detail-title">
          <h4 id="sessionDetailTitle">${session.task ? escapeHtml(session.task) : fsbUiHtml('Unknown task')}</h4>
          <span class="session-detail-status session-status-badge ${session.status}" id="sessionDetailStatus">${session.status}</span>
        </div>
        <div class="session-detail-actions">
          <button class="control-btn" id="exportSessionText" ${fsbUiTitle('Export as human-readable text')}>
            <i class="fas fa-file-alt"></i>
            ${fsbUiHtml('Export Text')}
          </button>
          <button class="control-btn" id="downloadSessionLogs" ${fsbUiTitle('Download JSON logs')}>
            <i class="fas fa-download"></i>
            ${fsbUiHtml('Download JSON')}
          </button>
          <button class="control-btn" id="closeSessionDetail">
            <i class="fas fa-times"></i>
            ${fsbUiHtml('Close')}
          </button>
        </div>
      </div>
      <div class="session-detail-meta" id="sessionDetailMeta">
        <div class="session-meta-item">
          <span class="session-meta-label">${fsbUiHtml('Session ID')}</span>
          <span class="session-meta-value">${session.id}</span>
        </div>
        <div class="session-meta-item">
          <span class="session-meta-label">${fsbUiHtml('Started')}</span>
          <span class="session-meta-value">${new Date(session.startTime).toLocaleString()}</span>
        </div>
        <div class="session-meta-item">
          <span class="session-meta-label">${fsbUiHtml('Ended')}</span>
          <span class="session-meta-value">${new Date(session.endTime).toLocaleString()}</span>
        </div>
        <div class="session-meta-item">
          <span class="session-meta-label">${fsbUiHtml('Duration')}</span>
          <span class="session-meta-value">${formatSessionDuration(session.startTime, session.endTime)}</span>
        </div>
        <div class="session-meta-item">
          <span class="session-meta-label">${fsbUiHtml('Actions')}</span>
          <span class="session-meta-value">${session.actionCount || 0}</span>
        </div>
        <div class="session-meta-item">
          <span class="session-meta-label">${fsbUiHtml('Iterations')}</span>
          <span class="session-meta-value">${session.iterationCount || 'N/A'}</span>
        </div>
      </div>
      <div class="session-replay-container" id="sessionReplayContainer">
        <div class="replay-controls">
          <button class="replay-btn" id="prevStep" disabled>
            <i class="fas fa-chevron-left"></i> ${fsbUiHtml('Prev')}
          </button>
          <span class="replay-step-indicator" id="replayStepIndicator">${fsbUiEscape(fsbUiLine('Step $CURRENT$ of $TOTAL$', { current: '0', total: '0' }))}</span>
          <button class="replay-btn" id="nextStep" disabled>
            ${fsbUiHtml('Next')} <i class="fas fa-chevron-right"></i>
          </button>
        </div>
        <div class="replay-step-content" id="replayStepContent">
          <div class="step-placeholder">${fsbUiHtml('Loading replay data...')}</div>
        </div>
        <div class="replay-summary" id="replaySummary" style="display: none;"></div>
      </div>
      <div class="session-logs-section">
        <button class="logs-toggle-btn" id="toggleRawLogs">
          <i class="fas fa-chevron-down"></i> ${fsbUiHtml('Show Raw Logs')}
        </button>
        <div class="session-logs-container" id="rawLogsContainer" style="display: none;">
          <pre class="session-logs-content" id="sessionLogsContent">${fsbUiHtml('Loading...')}</pre>
          ${session._journalHasMore ? `<button class="control-btn" id="loadMoreSessionEvents">${fsbUiEscape(fsbUiLine('Load next 500 events'))}</button>` : ''}
        </div>
      </div>
    </div>
  `;
}

/**
 * Attach event listeners to the dynamically created inline panel buttons
 * @param {HTMLElement} wrapper - The .session-detail-wrapper element
 * @param {Object} session - The session data object
 */
function attachInlinePanelListeners(wrapper, session) {
  setReplayStepIndicator(0, 0, wrapper.querySelector('#replayStepIndicator'));
  const exportTextBtn = wrapper.querySelector('#exportSessionText');
  const downloadBtn = wrapper.querySelector('#downloadSessionLogs');
  const closeBtn = wrapper.querySelector('#closeSessionDetail');
  const prevStepBtn = wrapper.querySelector('#prevStep');
  const nextStepBtn = wrapper.querySelector('#nextStep');
  const toggleRawLogsBtn = wrapper.querySelector('#toggleRawLogs');
  const loadMoreEventsBtn = wrapper.querySelector('#loadMoreSessionEvents');

  if (exportTextBtn) {
    exportTextBtn.addEventListener('click', () => {
      exportSessionText(session.id, session.storageBackend);
    });
  }

  if (downloadBtn) {
    downloadBtn.addEventListener('click', () => {
      downloadSessionLogs(session.id, session.storageBackend);
    });
  }

  if (closeBtn) {
    closeBtn.addEventListener('click', collapseSessionDetail);
  }

  if (prevStepBtn) {
    prevStepBtn.addEventListener('click', () => {
      if (currentStepIndex > 0) {
        renderStep(currentStepIndex - 1);
      }
    });
  }

  if (nextStepBtn) {
    nextStepBtn.addEventListener('click', () => {
      if (currentReplayData && currentStepIndex < currentReplayData.steps.length - 1) {
        renderStep(currentStepIndex + 1);
      }
    });
  }

  if (toggleRawLogsBtn) {
    toggleRawLogsBtn.addEventListener('click', () => {
      const rawLogsContainer = wrapper.querySelector('#rawLogsContainer');
      if (rawLogsContainer) {
        const isVisible = rawLogsContainer.style.display !== 'none';
        rawLogsContainer.style.display = isVisible ? 'none' : 'block';
        toggleRawLogsBtn.innerHTML = isVisible
          ? '<i class="fas fa-chevron-down"></i> ' + fsbUiHtml('Show Raw Logs')
          : '<i class="fas fa-chevron-up"></i> ' + fsbUiHtml('Hide Raw Logs');
        toggleRawLogsBtn.classList.toggle('expanded', !isVisible);
      }
    });
  }

  if (loadMoreEventsBtn) {
    // The button is the live node, so later labels replace this one in place.
    fsbUiSet(loadMoreEventsBtn, "Load next 500 events");
    loadMoreEventsBtn.addEventListener('click', async () => {
      if (!session._journalHasMore || !Number.isFinite(session._journalNextSequence)) return;
      loadMoreEventsBtn.disabled = true;
      fsbUiSet(loadMoreEventsBtn, "Loading...");
      try {
        const page = await loadSessionDetail(session.id, session._journalNextSequence);
        if (!page) throw new Error('Session events could not be loaded');
        if (currentViewingSession?.id !== session.id) return;
        session._journalEvents.push(...(page._journalEvents || []));
        session.logs.push(...(page.logs || []));
        session.actionHistory.push(...(page.actionHistory || []));
        session._journalHasMore = page._journalHasMore === true;
        session._journalNextSequence = page._journalNextSequence;
        const logsEl = wrapper.querySelector('#sessionLogsContent');
        if (logsEl) logsEl.textContent = formatSessionLogsForDisplay(session);
        if (session._journalHasMore) {
          loadMoreEventsBtn.disabled = false;
          fsbUiSet(loadMoreEventsBtn, "Load next 500 events");
        } else {
          loadMoreEventsBtn.remove();
        }
      } catch (error) {
        loadMoreEventsBtn.disabled = false;
        fsbUiSet(loadMoreEventsBtn, "Retry loading events");
        showToast(fsbUiLine('Failed to load more session events: $ERROR$', { error: { english: error.message } }), 'error');
      }
    });
  }
}

/**
 * Download raw JSON data for a specific session
 * @param {string} sessionId - The session ID to download
 */
async function downloadSessionLogs(sessionId, storageBackend) {
  try {
    if (storageBackend === 'journal-v2') {
      const result = await saveJournalSessionExport(sessionId, 'json');
      if (result.cancelled) return;
      showToast('Session JSON downloaded', 'success');
      addLog('info', `Downloaded session ${sessionId}`);
      return;
    }
    const detailResponse = await chrome.runtime.sendMessage({
      action: 'getSessionDetail', sessionId, afterSequence: -1, limit: 1
    });
    if (detailResponse?.success && detailResponse.session?.storageBackend === 'journal-v2') {
      throw new Error('Retry the journal export from its session-history download button');
    }
    const stored = await chrome.storage.local.get(['fsbSessionLogs']);
    const sessionStorage = stored.fsbSessionLogs || {};
    const session = sessionStorage[sessionId];

    if (!session) {
      showToast('Session not found', 'error');
      return;
    }

    // Download raw JSON session data
    const jsonStr = JSON.stringify(session, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const timestamp = new Date(session.startTime).toISOString().split('T')[0];
    const filename = `fsb-session-${timestamp}-${sessionId.replace('session_', '')}.json`;

    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    showToast('Session JSON downloaded', 'success');
    addLog('info', `Downloaded session ${sessionId}`);

  } catch (error) {
    console.error('Failed to download session:', error);
    showToast('Failed to download session logs', 'error');
  }
}

/**
 * Delete a specific session
 * @param {string} sessionId - The session ID to delete
 */
async function deleteSession(sessionId) {
  if (!confirm(fsbUiLine('Are you sure you want to delete this session? This cannot be undone.'))) {
    return;
  }

  try {
    const response = await chrome.runtime.sendMessage({
      action: 'deleteSessionHistory',
      sessionId
    });
    if (!response?.success) throw new Error(response?.error || 'Failed to delete session history');

    // Close detail panel if viewing this session
    if (currentViewingSession && currentViewingSession.id === sessionId) {
      closeSessionDetail();
    }

    // Refresh list
    loadSessionList();

    showToast('Session deleted', 'success');
    addLog('info', `Deleted session ${sessionId}`);

  } catch (error) {
    console.error('Failed to delete session:', error);
    showToast('Failed to delete session', 'error');
  }
}

/**
 * Clear all saved sessions
 */
async function clearAllSessions() {
  if (!confirm(fsbUiLine('Are you sure you want to delete ALL session history? This cannot be undone.'))) {
    return;
  }

  try {
    const response = await chrome.runtime.sendMessage({ action: 'clearSessionHistory' });
    if (!response?.success) throw new Error(response?.error || 'Failed to clear session history');

    closeSessionDetail();
    loadSessionList();

    showToast('All sessions cleared', 'success');
    addLog('info', 'All sessions cleared');

  } catch (error) {
    console.error('Failed to clear sessions:', error);
    showToast('Failed to clear sessions', 'error');
  }
}

// Session functions are now accessed via event delegation - no global window exposure needed

/**
 * Format session logs for display in the detail panel
 * @param {Object} session - The session object
 * @returns {string} Formatted logs text
 */
function formatSessionLogsForDisplay(session) {
  if (!session.logs || session.logs.length === 0) {
    return 'No logs recorded for this session.';
  }

  return session.logs.map(log => {
    const time = new Date(log.timestamp).toLocaleTimeString('en-US', {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });

    let line = `[${time}] [${log.level.toUpperCase()}] ${log.message}`;

    // Add relevant data if present
    if (log.data) {
      const dataStr = formatLogDataCompact(log.data);
      if (dataStr) {
        line += `\n    ${dataStr}`;
      }
    }

    return line;
  }).join('\n');
}

/**
 * Format log data compactly for display
 * @param {Object} data - Log data object
 * @returns {string} Formatted data string
 */
function formatLogDataCompact(data) {
  if (!data) return '';

  const parts = [];

  if (data.action) {
    const paramsStr = JSON.stringify(data.action.params || {});
    parts.push(`Action: ${data.action.tool}(${paramsStr.substring(0, 100)}${paramsStr.length > 100 ? '...' : ''})`);
  }
  if (data.result && typeof data.result === 'object' && data.result.success !== undefined) {
    parts.push(`Result: ${data.result.success ? 'success' : 'failed'}`);
    if (data.result.error) {
      parts.push(`Error: ${data.result.error}`);
    }
  }
  if (data.iterationCount !== undefined) {
    parts.push(`Iteration: ${data.iterationCount}`);
  }
  if (data.taskComplete !== undefined) {
    parts.push(`Task Complete: ${data.taskComplete}`);
  }
  if (data.actionCount !== undefined && parts.length === 0) {
    parts.push(`Actions: ${data.actionCount}`);
  }

  return parts.join(' | ');
}

/**
 * Format session date for display
 * @param {number} timestamp - Unix timestamp
 * @returns {string} Formatted date string
 */
function formatSessionDate(timestamp) {
  if (!timestamp) return 'Unknown';

  const date = new Date(timestamp);
  const now = new Date();
  const diffMs = now - date;
  const diffHours = diffMs / (1000 * 60 * 60);

  if (diffHours < 1) {
    const mins = Math.floor(diffMs / (1000 * 60));
    return `${mins}m ago`;
  } else if (diffHours < 24) {
    return `${Math.floor(diffHours)}h ago`;
  } else if (diffHours < 48) {
    return 'Yesterday';
  } else {
    return date.toLocaleDateString();
  }
}

/**
 * Format session duration
 * @param {number} startTime - Start timestamp
 * @param {number} endTime - End timestamp
 * @returns {string} Formatted duration string
 */
function formatSessionDuration(startTime, endTime) {
  if (!startTime || !endTime) return 'Unknown';

  const durationMs = endTime - startTime;
  const seconds = Math.floor(durationMs / 1000);
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;

  if (minutes > 0) {
    return `${minutes}m ${remainingSeconds}s`;
  }
  return `${seconds}s`;
}

/**
 * Escape HTML special characters
 * @param {string} str - String to escape
 * @returns {string} Escaped string
 */
function escapeHtml(str) {
  if (!str) return '';
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

// ==========================================
// Session Replay Functions
// ==========================================

/**
 * Render session replay data with step-by-step navigation
 * @param {string} sessionId - The session ID to render replay for
 */
async function renderSessionReplay(sessionId) {
  // Get replay data from background (automationLogger runs there)
  const response = await chrome.runtime.sendMessage({
    action: 'getSessionReplayData',
    sessionId
  });

  if (!response?.replay || !response.replay.steps || response.replay.steps.length === 0) {
    document.getElementById('replayStepContent').innerHTML = '<div class="step-placeholder">' + fsbUiHtml('No replay data available for this session') + '</div>';
    document.getElementById('replaySummary').style.display = 'none';
    document.getElementById('prevStep').disabled = true;
    document.getElementById('nextStep').disabled = true;
    setReplayStepIndicator(0, 0);
    return;
  }

  currentReplayData = response.replay;
  currentStepIndex = 0;

  // Update controls
  document.getElementById('prevStep').disabled = true;
  document.getElementById('nextStep').disabled = currentReplayData.steps.length <= 1;

  // Render first step
  renderStep(0);

  // Show summary
  renderReplaySummary();
}

// The replay counter is one live node, so a language change rewrites the whole
// "Step N of M" line, in the word order of that language.
function setReplayStepIndicator(current, total, indicator) {
  const el = indicator || document.getElementById('replayStepIndicator');
  if (el) fsbUiSet(el, 'Step $CURRENT$ of $TOTAL$', { current: String(current), total: String(total) });
}

/**
 * Render a specific step in the replay
 * @param {number} index - Step index to render
 */
function renderStep(index) {
  if (!currentReplayData || !currentReplayData.steps) return;

  const step = currentReplayData.steps[index];
  if (!step) return;

  currentStepIndex = index;
  setReplayStepIndicator(index + 1, currentReplayData.steps.length);
  document.getElementById('prevStep').disabled = index === 0;
  document.getElementById('nextStep').disabled = index === currentReplayData.steps.length - 1;

  const statusClass = step.result.success ? 'success' : 'failed';
  const statusText = step.result.success ? 'OK' : 'FAILED';

  // Both session stores record the page each step ran on (targeting.url);
  // neither records a selector or element, so only the page is shown.
  const pageUrl = step.targeting?.url;
  let html = `
    <div class="step-header">
      <span class="step-status ${statusClass}">${statusText}</span>
      <strong>${escapeHtml(step.action.tool)}</strong>
    </div>
    ${pageUrl ? `<div class="step-section">
      <h5>${fsbUiHtml('Targeting')}</h5>
      <div class="step-detail">${fsbUiHtml('Page: $URL$', { url: pageUrl })}</div>
    </div>` : ''}
  `;

  // Show action parameters if any
  if (step.action.params && Object.keys(step.action.params).length > 0) {
    const paramsStr = JSON.stringify(step.action.params, null, 2);
    html += `
      <div class="step-section">
        <h5>${fsbUiHtml('Parameters')}</h5>
        <div class="step-detail" style="white-space: pre-wrap; font-size: 0.8rem;">${escapeHtml(paramsStr.substring(0, 300))}${paramsStr.length > 300 ? '...' : ''}</div>
      </div>
    `;
  }

  if (!step.result.success && step.result.diagnostic) {
    html += `
      <div class="step-section">
        <h5>${fsbUiHtml('Diagnostic')}</h5>
        <div class="step-detail" style="color: var(--error-color);">${step.result.diagnostic.message ? escapeHtml(step.result.diagnostic.message) : fsbUiHtml('Unknown error')}</div>
        ${step.result.diagnostic.details ? `<div class="step-detail">${escapeHtml(step.result.diagnostic.details)}</div>` : ''}
        ${step.result.diagnostic.suggestions && step.result.diagnostic.suggestions.length > 0 ? `<div class="step-detail">${fsbUiHtml('Suggestions:')}<br>${step.result.diagnostic.suggestions.map(s => '  - ' + escapeHtml(s)).join('<br>')}</div>` : ''}
      </div>
    `;
  } else if (!step.result.success && step.result.error) {
    html += `
      <div class="step-section">
        <h5>${fsbUiHtml('Error')}</h5>
        <div class="step-detail" style="color: var(--error-color);">${escapeHtml(step.result.error)}</div>
      </div>
    `;
  }

  document.getElementById('replayStepContent').innerHTML = html;
}

/**
 * Render the replay summary section
 */
function renderReplaySummary() {
  if (!currentReplayData || !currentReplayData.summary) {
    document.getElementById('replaySummary').style.display = 'none';
    return;
  }

  const summary = currentReplayData.summary;
  const retainedRange = summary.truncated
    ? ' | ' + fsbUiHtml('latest $COUNT$ of $TOTAL$', { count: summary.totalSteps, total: summary.totalSourceSteps })
    : '';
  let summaryHtml = `
    <strong>${fsbUiHtml('Summary:')}</strong> ${fsbUiHtml('$DONE$/$TOTAL$ steps successful', { done: summary.successfulSteps, total: summary.totalSteps })}
    ${summary.failedSteps > 0 ? ` | <span style="color: var(--error-color);">${fsbUiHtml('$COUNT$ failed', { count: summary.failedSteps })}</span>` : ''}
    ${retainedRange}
  `;

  document.getElementById('replaySummary').innerHTML = summaryHtml;
  document.getElementById('replaySummary').style.display = 'block';
}

/**
 * Export session as human-readable text
 * @param {string} sessionId - The session ID to export
 */
async function exportSessionText(sessionId, storageBackend) {
  try {
    if (storageBackend === 'journal-v2') {
      const result = await saveJournalSessionExport(sessionId, 'text');
      if (result.cancelled) return;
      showToast('Session report exported', 'success');
      addLog('info', `Exported session ${sessionId} as text`);
      return;
    }
    const detailResponse = await chrome.runtime.sendMessage({
      action: 'getSessionDetail', sessionId, afterSequence: -1, limit: 1
    });
    let parts;
    if (detailResponse?.success && detailResponse.session?.storageBackend === 'journal-v2') {
      throw new Error('Retry the journal export from its session-history Export Text button');
    } else {
      const response = await chrome.runtime.sendMessage({
        action: 'exportSessionHumanReadable',
        sessionId
      });
      parts = response?.text ? [response.text] : null;
    }

    if (parts) {
      const blob = new Blob(parts, { type: 'text/plain' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = sessionExportFilename(sessionId, 'text');
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      showToast('Session report exported', 'success');
      addLog('info', `Exported session ${sessionId} as text`);
    } else {
      showToast('Failed to export session', 'error');
    }
  } catch (error) {
    console.error('Failed to export session text:', error);
    showToast('Export failed: ' + error.message, 'error');
  }
}

// ==========================================
// Vault
// ==========================================
// The Vault page lives in vault-page.js (window.fsbVaultPage), which calls
// the vault over its own port (vault/vault-page-client.js). The Enable
// Auto-Login and Enable Saved Payment Methods switches on that page are
// saved by vault-page.js as soon as they change, not with the Save bar.

// Memory and the showcase About page share the tested sites renderer and data.
const memoryGraph = (() => {
  let reducedMotionQuery = null;
  let listening = false;
  let rendered = false;
  let visible = false;
  let detail = 'simple';
  let query = '';

  const graph = () => (typeof KnowledgeGraph !== 'undefined' ? KnowledgeGraph : null);
  const reducedMotion = () => !!(reducedMotionQuery && reducedMotionQuery.matches);

  function applyGraphCopy() {
    const subtitle = document.getElementById('memoryGraphSubtitle');
    const categories = window.FSB_TESTED_SITES;
    if (subtitle && Array.isArray(categories)) {
      const total = categories.reduce((sum, category) => sum + category.sites.length, 0);
      const count = document.createElement('strong');
      count.textContent = total.toLocaleString(document.documentElement.lang || 'en');
      const line = fsbUiLine('Battle-tested on $COUNT$ sites. Explore the tasks FSB handled without flinching.', { count: '$COUNT$' });
      const [before, after] = line.split('$COUNT$');
      subtitle.replaceChildren(before, count, after);
    }
    window.__FSB_CATEGORY_LABELS = {
      'E-Commerce & Shopping': fsbUiLine('E-Commerce & Shopping'),
      'Travel & Booking': fsbUiLine('Travel & Booking'),
      'Finance & Trading': fsbUiLine('Finance & Trading'),
      'Career & Job Search': fsbUiLine('Career & Job Search'),
      'Education': fsbUiLine('Education'),
      'Health': fsbUiLine('Health'),
      'Housing': fsbUiLine('Housing'),
      'Media': fsbUiLine('Media'),
      'Sports': fsbUiLine('Sports'),
      'Reference': fsbUiLine('Reference'),
      'Coding Platforms': fsbUiLine('Coding Platforms'),
      'Utilities': fsbUiLine('Utilities'),
      'Email Platforms': fsbUiLine('Email Platforms'),
    };
    window.__FSB_GRAPH_COPY = {
      siteCount: (count) => fsbUiLine(count === 1 ? '$COUNT$ site' : '$COUNT$ sites', { count }),
      benchmarkTasks: fsbUiLine('Benchmark tasks completed'),
      session: fsbUiLine('Recorded session'),
      readThread: fsbUiLine('Read an existing email conversation.'),
      readListing: fsbUiLine('Read a listing.'),
      readHotel: fsbUiLine('Read hotel details.'),
      readRate: fsbUiLine('Read a room rate.'),
      readResults: fsbUiLine('Read search results.'),
      readReference: fsbUiLine('Read reference material.'),
      inspectForm: fsbUiLine('Inspect form fields.'),
      inspectControls: fsbUiLine('Inspect page controls.'),
      inspectExample: fsbUiLine('Inspect an interactive example.'),
      inspectEditor: fsbUiLine('Read the contents of an editor.'),
      readValue: fsbUiLine('Read a calculated result.'),
      inspectModel: fsbUiLine('Inspect a 3D model.'),
    };
  }

  function renderLegend() {
    const list = document.getElementById('memoryGraphLegend');
    const categories = window.FSB_TESTED_SITES;
    if (!list || !Array.isArray(categories)) return;
    const labels = window.__FSB_CATEGORY_LABELS || {};
    list.replaceChildren(...categories.map((category) => {
      const item = document.createElement('li');
      item.className = 'memory-graph-legend-item';
      const dot = document.createElement('span');
      dot.className = 'memory-graph-legend-dot';
      dot.setAttribute('aria-hidden', 'true');
      dot.style.setProperty('--kg-dot', category.color);
      dot.style.setProperty('--kg-dot-dark', category.colorDark || category.color);
      const name = document.createElement('span');
      name.textContent = Object.prototype.hasOwnProperty.call(labels, category.name) ? labels[category.name] : category.name;
      const count = document.createElement('span');
      count.className = 'memory-graph-legend-count';
      count.setAttribute('translate', 'no');
      count.textContent = String(category.sites.length);
      item.append(dot, name, count);
      return item;
    }));
  }

  function setDetail(level) {
    if ((level !== 'simple' && level !== 'full') || level === detail) return;
    detail = level;
    document.querySelectorAll('#memoryGraphDetail .detail-btn[data-detail]').forEach((button) => {
      const on = button.dataset.detail === level;
      button.classList.toggle('active', on);
      button.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    const kg = graph();
    if (kg && rendered) kg.setDetailLevel(level);
  }

  // resume() resizes the canvas and draws a frame at once; pause() stops the
  // loop before the next one.
  function drawStill() {
    const kg = graph();
    if (!kg || !rendered) return;
    kg.resume();
    kg.pause();
  }

  function redrawIfStill() {
    if (visible && rendered && reducedMotion() && !document.hidden) drawStill();
  }

  // Listeners go on when the tab is first shown, so loading the page adds none.
  function listen() {
    if (listening) return;
    listening = true;
    reducedMotionQuery = typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;
    if (reducedMotionQuery && typeof reducedMotionQuery.addEventListener === 'function') {
      reducedMotionQuery.addEventListener('change', () => {
        const kg = graph();
        if (!kg || !rendered || !visible) return;
        if (reducedMotion()) kg.pause();
        else kg.resume();
      });
    }
    window.addEventListener('resize', redrawIfStill);
    document.addEventListener('visibilitychange', redrawIfStill);
    new MutationObserver(redrawIfStill).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    if (globalThis.fsbUiLocale && typeof fsbUiLocale.onChange === 'function') {
      fsbUiLocale.onChange(() => {
        applyGraphCopy();
        renderLegend();
        const kg = graph();
        if (!kg || !rendered) return;
        kg.refresh();
        redrawIfStill();
      });
    }
    const toggle = document.getElementById('memoryGraphDetail');
    if (toggle) {
      toggle.addEventListener('click', (event) => {
        const button = event.target && event.target.closest ? event.target.closest('.detail-btn[data-detail]') : null;
        if (button) setDetail(button.dataset.detail);
      });
    }
    const search = document.getElementById('memoryGraphSearch');
    if (search) {
      query = search.value || '';
      search.addEventListener('input', () => {
        query = search.value;
        const kg = graph();
        if (kg && rendered) kg.highlight(query);
      });
    }
  }

  function enter() {
    visible = true;
    const kg = graph();
    const host = document.getElementById('memoryGraph');
    if (!kg || !host) return;
    listen();
    if (!rendered) {
      applyGraphCopy();
      renderLegend();
      kg.render(host, { detailLevel: detail, siteList: document.getElementById('testedSiteNames'),
        evidenceOutput: document.getElementById('memoryGraphEvidence') });
      rendered = true;
      if (reducedMotion()) kg.pause();
      // After pause, so a paused graph draws the highlight as a still frame.
      if (query) kg.highlight(query);
    } else if (reducedMotion()) {
      drawStill();
    } else {
      kg.resume();
    }
  }

  function leave() {
    visible = false;
    const kg = graph();
    if (kg && rendered) kg.pause();
  }

  return { enter, leave };
})();

// Sections that read their data again each time they are shown.
function initializeSectionRefresh() {
  const origSwitchSection = switchSection;
  switchSection = function(sectionId) {
    origSwitchSection(sectionId);
    const section = normalizeSectionId(sectionId);
    const vaultPage = globalThis.fsbVaultPage;
    if (vaultPage) {
      if (section === 'vault') vaultPage.open();
      else vaultPage.leave();
    }
    if (section === 'advanced') {
      askForVoiceModels();
      void renderVoiceMode();
    }
    // Refresh memory tab when switching to it (picks up changes made while off-screen)
    if (section === 'memory') {
      loadMemoryDashboard();
      memoryGraph.enter();
    } else {
      memoryGraph.leave();
    }
  };
}

document.addEventListener('DOMContentLoaded', () => {
  // Delay slightly to ensure all other init is done
  setTimeout(() => {
    initializeSectionRefresh();
    const vaultPage = globalThis.fsbVaultPage;
    if (vaultPage) {
      vaultPage.init();
      // Opened straight onto the Vault page (URL hash): read it now.
      if (document.getElementById('vault')?.classList.contains('active')) vaultPage.open();
    }
    // Opened straight onto the Memory tab (URL hash): start its graph now.
    if (document.getElementById('memory')?.classList.contains('active')) memoryGraph.enter();
  }, 200);
});

function formatTimeAgo(timestamp) {
  const diff = Date.now() - timestamp;
  if (diff < 60000) return 'Just now';
  if (diff < 3600000) return Math.floor(diff / 60000) + 'm ago';
  if (diff < 86400000) return Math.floor(diff / 3600000) + 'h ago';
  return Math.floor(diff / 86400000) + 'd ago';
}

// ===== Memory Dashboard =====

let memorySearchDebounce = null;

function initializeMemorySection() {
  const consolidateBtn = document.getElementById('btnConsolidateMemories');
  const exportBtn = document.getElementById('btnExportMemories');
  const clearBtn = document.getElementById('btnClearMemories');
  const searchInput = document.getElementById('memorySearchInput');
  const typeFilter = document.getElementById('memoryTypeFilter');

  if (consolidateBtn) consolidateBtn.addEventListener('click', consolidateMemories);
  if (exportBtn) exportBtn.addEventListener('click', exportMemories);
  if (clearBtn) clearBtn.addEventListener('click', clearAllMemories);

  if (searchInput) {
    searchInput.addEventListener('input', () => {
      clearTimeout(memorySearchDebounce);
      memorySearchDebounce = setTimeout(() => searchMemories(), 300);
    });
  }

  if (typeFilter) {
    typeFilter.addEventListener('change', () => searchMemories());
  }

  // Overflow menu toggle
  const overflowBtn = document.getElementById('btnMemoryOverflow');
  const overflowDropdown = document.getElementById('memoryOverflowDropdown');
  if (overflowBtn && overflowDropdown) {
    overflowBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      overflowDropdown.classList.toggle('visible');
    });
    document.addEventListener('click', () => {
      overflowDropdown.classList.remove('visible');
    });
    // Prevent dropdown from closing when clicking inside it
    overflowDropdown.addEventListener('click', (e) => {
      e.stopPropagation();
    });
  }

  loadMemoryDashboard();
}

/**
 * Smart memory refresh that preserves expanded panel state and scroll position.
 * Called by the chrome.storage.onChanged listener when fsb_memories changes.
 */
async function _smartMemoryRefresh() {
  // Save expanded panel state before re-rendering
  const expandedDetail = document.querySelector('.memory-item.detail-expanded');
  const expandedMemoryId = expandedDetail?.dataset?.memoryId || null;

  // Save scroll position
  const scrollContainer = document.getElementById('memoryListContainer');
  const scrollTop = scrollContainer?.scrollTop || 0;

  // Reload data (this re-renders the memory list)
  await loadMemoryDashboard();

  // Restore expanded state if an item was expanded
  if (expandedMemoryId) {
    const restoredItem = document.querySelector(`.memory-item[data-memory-id="${expandedMemoryId}"]`);
    if (restoredItem) {
      // Small delay to let the DOM settle after re-render
      setTimeout(() => {
        toggleMemoryDetail(restoredItem);
      }, 100);
    }
  }

  // Restore scroll position
  if (scrollContainer) {
    scrollContainer.scrollTop = scrollTop;
  }
}

async function loadMemoryDashboard() {
  try {
    if (typeof memoryManager === 'undefined') return;

    const stats = await memoryManager.getStats();
    updateMemoryStats(stats);

    const memories = await memoryManager.getAll();
    renderMemoryList(memories);

    // Refresh memory cost panel alongside memory data
    loadMemoryCostPanel();
  } catch (error) {
    console.error('[Options] Failed to load memory dashboard:', error);
  }
}

// The row under the Dashboard's figures: what automation cost, and how much
// Memory stores.
function loadDashboardCostBreakdown() {
  void renderMemoryStorage();
  if (!analytics || !analytics.initialized) return;

  const automationStats = analytics.getStatsBySource('30d', 'automation');
  const elAuto = document.getElementById('costAutomation');
  if (elAuto) elAuto.textContent = '$' + (automationStats.totalCost || 0).toFixed(2);
}

// What the Memory page keeps in chrome.storage.local: the session history with
// its logs, the list of recordings, and the learned memories with their index.
const MEMORY_PAGE_KEYS = ['fsbSessionLogs', 'fsbSessionIndex', 'fsbPageRecordingIndex', 'fsb_memories', 'fsb_memory_index'];

// The bytes behind the Memory page: the above and the recordings, which are in
// IndexedDB and carry their own size. A part that cannot be read counts as
// nothing. The step logs of MCP sessions (utils/mcp-lattice-journal.js) and the
// recordings' thumbnails have no size to read, so they are not in it.
async function memoryStorageBytes() {
  const [recordings, kept] = await Promise.all([
    Promise.resolve().then(() => globalThis.FsbPageRecordingStore?.listRecordings()).catch(() => []),
    Promise.resolve().then(() => chrome.storage.local.getBytesInUse(MEMORY_PAGE_KEYS)).catch(() => 0)
  ]);
  return (recordings || []).reduce((sum, row) => sum + (Number(row.bytes) || 0), Number(kept) || 0);
}

// Always in megabytes of 1,000,000 bytes, as the sizes in Session History are counted.
function formatMegabytes(bytes) {
  const megabytes = bytes / 1e6;
  return new Intl.NumberFormat(globalThis.fsbUiLocale?.current(), {
    style: 'unit', unit: 'megabyte', unitDisplay: 'short', maximumFractionDigits: megabytes < 10 ? 2 : 1
  }).format(megabytes);
}

async function renderMemoryStorage() {
  const node = document.getElementById('costMemory');
  if (node) node.textContent = formatMegabytes(await memoryStorageBytes());
}

// Load memory-specific cost panel in the Memory tab
function loadMemoryCostPanel() {
  if (!analytics || !analytics.initialized) return;

  const memStats = analytics.getStatsBySource('30d', 'memory');
  const sitemapStats = analytics.getStatsBySource('30d', 'sitemap');
  const totalCost = (memStats.totalCost || 0) + (sitemapStats.totalCost || 0);
  const totalRequests = (memStats.totalRequests || 0) + (sitemapStats.totalRequests || 0);
  const totalTokens = (memStats.totalTokens || 0) + (sitemapStats.totalTokens || 0);

  const elCost = document.getElementById('memCostTotal');
  const elReqs = document.getElementById('memCostRequests');
  const elTokens = document.getElementById('memCostTokens');

  if (elCost) elCost.textContent = '$' + totalCost.toFixed(4);
  if (elReqs) elReqs.textContent = totalRequests.toLocaleString();
  if (elTokens) {
    // Format tokens: 12345 -> "12.3K", 1234567 -> "1.2M"
    if (totalTokens >= 1000000) {
      elTokens.textContent = (totalTokens / 1000000).toFixed(1) + 'M';
    } else if (totalTokens >= 1000) {
      elTokens.textContent = (totalTokens / 1000).toFixed(1) + 'K';
    } else {
      elTokens.textContent = totalTokens.toLocaleString();
    }
  }
}

function updateMemoryStats(stats) {
  const el = (id, val) => {
    const e = document.getElementById(id);
    if (e) e.textContent = val;
  };

  el('memStatTotal', stats.totalCount);
  el('memStatEpisodic', stats.byType?.episodic || 0);
  el('memStatSemantic', stats.byType?.semantic || 0);
  el('memStatProcedural', stats.byType?.procedural || 0);

  const kb = Math.round(stats.estimatedBytes / 1024);
  el('memStatStorage', kb > 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${kb} KB`);
  el('memStatUtilization', `${stats.utilizationPercent}%`);
}

function renderMemoryList(memories) {
  const container = document.getElementById('memoryList');
  const emptyState = document.getElementById('memoryEmptyState');
  if (!container) return;

  // Clean up any open detail panels before re-render
  const activeDetails = container.parentElement
    ? container.parentElement.querySelectorAll('.memory-detail-panel')
    : container.querySelectorAll('.memory-detail-panel');
  activeDetails.forEach(dp => dp.remove());

  if (memories.length === 0) {
    container.innerHTML = '';
    if (emptyState) {
      container.appendChild(emptyState);
      emptyState.style.display = '';
    }
    return;
  }

  if (emptyState) emptyState.style.display = 'none';

  // Sort by most recently accessed
  const sorted = [...memories].sort((a, b) => b.lastAccessedAt - a.lastAccessedAt);

  container.innerHTML = sorted.map(memory => {
    const typeIcon = {
      episodic: 'fa-clock',
      semantic: 'fa-lightbulb',
      procedural: 'fa-list-ol'
    }[memory.type] || 'fa-circle';

    const typeLabel = memory.type.charAt(0).toUpperCase() + memory.type.slice(1);
    const domain = memory.metadata?.domain;
    const age = formatTimeAgo(memory.createdAt);
    const accesses = memory.accessCount || 0;
    const confidence = Math.round((memory.metadata?.confidence || 0) * 100);
    const tags = (memory.metadata?.tags || []).slice(0, 3).join(', ');

    const chevronHtml = '<i class="fas fa-chevron-right detail-toggle-icon" ' + fsbUiTitle('Toggle details') + '></i>';

    return `
      <div class="session-item memory-item" data-memory-id="${memory.id}" data-expandable="true" style="cursor: pointer;">
        <div class="session-item-header memory-item-header">
          <i class="fas ${typeIcon} memory-item-icon" title="${typeLabel}"></i>
          <div class="memory-item-copy">
            <div class="memory-item-title">
              ${escapeHtml(memory.text)}
            </div>
            <div class="memory-item-meta">
              ${typeLabel} | ${domain ? escapeHtml(domain) : fsbUiHtml('Unknown')} | ${age} | ${fsbUiHtml('$COUNT$ accesses', { count: accesses })} | ${fsbUiHtml('$PERCENT$% conf', { percent: confidence })}${tags ? ' | ' + escapeHtml(tags) : ''}
            </div>
          </div>
          ${chevronHtml}
          <button class="control-btn small memory-delete-btn" data-id="${memory.id}" ${fsbUiTitle('Delete memory')}>
            <i class="fas fa-trash"></i>
          </button>
        </div>
      </div>
    `;
  }).join('');

  // Attach delete handlers
  container.querySelectorAll('.memory-delete-btn').forEach(btn => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const id = btn.dataset.id;
      if (confirm(fsbUiLine('Delete this memory?'))) {
        await memoryManager.delete(id);
        loadMemoryDashboard();
        showToast('Memory deleted', 'info');
      }
    });
  });

  // Attach click-to-expand handlers on all memory items
  container.querySelectorAll('.memory-item[data-expandable="true"]').forEach(item => {
    item.addEventListener('click', (e) => {
      // Don't trigger on button clicks
      if (e.target.closest('.control-btn')) return;
      toggleMemoryDetail(item);
    });
  });
}

/* ── Memory Detail Panel expand/collapse (all memory types) ── */

async function toggleMemoryDetail(memoryItem) {
  const memoryId = memoryItem.dataset.memoryId;

  // If already expanded, collapse
  if (memoryItem.classList.contains('detail-expanded')) {
    collapseMemoryDetail(memoryItem);
    return;
  }

  // Collapse any other currently expanded detail panel (accordion)
  const existingDetail = document.querySelector('.memory-item.detail-expanded');
  if (existingDetail) {
    collapseMemoryDetail(existingDetail);
  }

  // Fetch full memory data
  let memory;
  try {
    const memories = await memoryManager.getAll();
    memory = memories.find(m => m.id === memoryId);
  } catch (err) {
    showToast('Failed to load memory data', 'error');
    return;
  }
  if (!memory) {
    showToast('Memory not found', 'error');
    return;
  }

  // Build and insert the detail panel
  const panelHtml = renderMemoryDetailPanel(memory);
  const panelDiv = document.createElement('div');
  panelDiv.className = 'memory-detail-panel';
  panelDiv.innerHTML = panelHtml;
  memoryItem.classList.add('detail-expanded');
  memoryItem.after(panelDiv);

  // Scroll into view
  memoryItem.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function collapseMemoryDetail(memoryItem) {
  memoryItem.classList.remove('detail-expanded');
  const nextSibling = memoryItem.nextElementSibling;
  if (nextSibling && nextSibling.classList.contains('memory-detail-panel')) {
    nextSibling.remove();
  }
}

function renderMemoryDetailPanel(memory) {
  let content = '';

  switch (memory.type) {
    case 'episodic':
      content = renderEpisodicDetail(memory);
      break;
    case 'semantic':
      content = renderSemanticDetail(memory);
      break;
    case 'procedural':
      content = renderProceduralDetail(memory);
      break;
    default:
      content = `<div class="detail-section"><div class="detail-value">${escapeHtml(memory.text)}</div></div>`;
  }

  const aiSection = renderAIAnalysisSection(memory.aiAnalysis);

  return `
    <div class="detail-panel-inner">
      ${content}
      ${aiSection}
    </div>
  `;
}

function renderEpisodicDetail(memory) {
  const td = memory.typeData || {};
  const outcomeClass = {
    success: 'outcome-success',
    failure: 'outcome-failure',
    partial: 'outcome-partial'
  }[td.outcome] || 'outcome-unknown';

  const outcomeLabel = (td.outcome || 'unknown').charAt(0).toUpperCase() + (td.outcome || 'unknown').slice(1);

  // Format duration
  let durationStr = 'N/A';
  if (td.duration && td.duration > 0) {
    const totalSec = Math.round(td.duration / 1000);
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    durationStr = mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;
  }

  const stepsHtml = (td.stepsCompleted && td.stepsCompleted.length > 0)
    ? `<ul class="detail-list">${td.stepsCompleted.map(s => `<li>${escapeHtml(String(s))}</li>`).join('')}</ul>`
    : '<span class="detail-muted">' + fsbUiHtml('None recorded') + '</span>';

  const failuresHtml = (td.failures && td.failures.length > 0)
    ? `<ul class="detail-list">${td.failures.map(f => `<li>${escapeHtml(String(f))}</li>`).join('')}</ul>`
    : '<span class="detail-muted">' + fsbUiHtml('None') + '</span>';

  const finalUrlHtml = td.finalUrl
    ? `<div class="detail-section">
        <div class="detail-label">${fsbUiHtml('Final URL')}</div>
        <div class="detail-value"><a href="${escapeHtml(td.finalUrl)}" target="_blank" rel="noopener">${escapeHtml(td.finalUrl)}</a></div>
      </div>`
    : '';

  return `
    <div class="detail-grid">
      <div class="detail-section">
        <div class="detail-label">${fsbUiHtml('Task')}</div>
        <div class="detail-value">${escapeHtml(td.task || 'N/A')}</div>
      </div>
      <div class="detail-section">
        <div class="detail-label">${fsbUiHtml('Outcome')}</div>
        <div class="detail-value"><span class="${outcomeClass}">${outcomeLabel}</span></div>
      </div>
      <div class="detail-section">
        <div class="detail-label">${fsbUiHtml('Duration')}</div>
        <div class="detail-value">${durationStr}</div>
      </div>
      <div class="detail-section">
        <div class="detail-label">${fsbUiHtml('Iterations')}</div>
        <div class="detail-value">${td.iterationCount || 0}</div>
      </div>
    </div>
    <div class="detail-section">
      <div class="detail-label">${fsbUiHtml('Steps Completed')}</div>
      ${stepsHtml}
    </div>
    <div class="detail-section">
      <div class="detail-label">${fsbUiHtml('Failures')}</div>
      ${failuresHtml}
    </div>
    ${finalUrlHtml}
  `;
}

function renderSemanticDetail(memory) {
  const td = memory.typeData || {};
  const categoryLabels = {
    selector: 'Selector',
    site_pattern: 'Site Pattern',
    general: 'General',
    user_preference: 'User Preference'
  };
  const categoryLabel = categoryLabels[td.category]
    ? fsbUiHtml(categoryLabels[td.category])
    : (td.category ? escapeHtml(td.category) : fsbUiHtml('General'));

  let categoryContent = '';

  if (td.category === 'selector' && td.selectorInfo) {
    // Render selector info as key-value table
    const rows = Object.entries(td.selectorInfo)
      .map(([key, val]) => `<tr><td class="detail-code">${escapeHtml(key)}</td><td>${escapeHtml(String(val))}</td></tr>`)
      .join('');
    categoryContent = `
      <div class="detail-section">
        <div class="detail-label">${fsbUiHtml('Selector Info')}</div>
        <table class="detail-table">
          <tbody>${rows}</tbody>
        </table>
      </div>
    `;
  } else if (td.category === 'site_pattern' && td.sitePattern) {
    const sp = td.sitePattern;
    categoryContent = `
      <div class="detail-section">
        <div class="detail-label">${fsbUiHtml('Site Pattern')}</div>
        <div class="detail-grid">
          <div class="detail-section">
            <div class="detail-label">${fsbUiHtml('Pages')}</div>
            <div class="detail-value">${sp.pageCount || 0}</div>
          </div>
          <div class="detail-section">
            <div class="detail-label">${fsbUiHtml('Forms')}</div>
            <div class="detail-value">${sp.formCount || 0}</div>
          </div>
        </div>
      </div>
    `;
  } else {
    // General or unknown category -- show the memory text prominently
    categoryContent = `
      <div class="detail-section">
        <div class="detail-value" style="font-size: 1.05em;">${escapeHtml(memory.text)}</div>
      </div>
    `;
  }

  const validatedHtml = td.validatedAt
    ? `<div class="detail-section">
        <div class="detail-label">${fsbUiHtml('Validated At')}</div>
        <div class="detail-value">${new Date(td.validatedAt).toLocaleString()}</div>
      </div>`
    : '';

  return `
    <div class="detail-grid">
      <div class="detail-section">
        <div class="detail-label">${fsbUiHtml('Category')}</div>
        <div class="detail-value">${categoryLabel}</div>
      </div>
    </div>
    ${categoryContent}
    ${validatedHtml}
  `;
}

function renderProceduralDetail(memory) {
  const td = memory.typeData || {};

  const stepsHtml = (td.steps && td.steps.length > 0)
    ? `<ol class="detail-list detail-list-ordered">${td.steps.map(s => `<li>${escapeHtml(String(s))}</li>`).join('')}</ol>`
    : '<span class="detail-muted">' + fsbUiHtml('No steps recorded') + '</span>';

  const selectorsHtml = (td.selectors && td.selectors.length > 0)
    ? `<ul class="detail-list">${td.selectors.map(s => `<li><code class="detail-code">${escapeHtml(String(s))}</code></li>`).join('')}</ul>`
    : '<span class="detail-muted">' + fsbUiHtml('None') + '</span>';

  // Success rate color
  const rate = (td.successRate ?? 1) * 100;
  const rateClass = rate >= 80 ? 'outcome-success' : rate >= 50 ? 'outcome-partial' : 'outcome-failure';

  const targetUrlHtml = td.targetUrl
    ? `<div class="detail-section">
        <div class="detail-label">${fsbUiHtml('Target URL')}</div>
        <div class="detail-value"><a href="${escapeHtml(td.targetUrl)}" target="_blank" rel="noopener">${escapeHtml(td.targetUrl)}</a></div>
      </div>`
    : '';

  return `
    <div class="detail-grid">
      <div class="detail-section">
        <div class="detail-label">${fsbUiHtml('Success Rate')}</div>
        <div class="detail-value"><span class="${rateClass}">${Math.round(rate)}%</span></div>
      </div>
      <div class="detail-section">
        <div class="detail-label">${fsbUiHtml('Total Runs')}</div>
        <div class="detail-value">${td.totalRuns || 0}</div>
      </div>
    </div>
    <div class="detail-section">
      <div class="detail-label">${fsbUiHtml('Steps')}</div>
      ${stepsHtml}
    </div>
    <div class="detail-section">
      <div class="detail-label">${fsbUiHtml('Selectors Used')}</div>
      ${selectorsHtml}
    </div>
    ${targetUrlHtml}
  `;
}

function renderAIAnalysisSection(aiAnalysis) {
  if (!aiAnalysis || typeof aiAnalysis !== 'object') return '';

  const entries = Object.entries(aiAnalysis);
  if (entries.length === 0) return '';

  const renderValue = (val) => {
    if (Array.isArray(val)) {
      if (val.length === 0) return '<span class="detail-muted">' + fsbUiHtml('None') + '</span>';
      return `<ul class="detail-list">${val.map(v => `<li>${escapeHtml(String(v))}</li>`).join('')}</ul>`;
    }
    if (typeof val === 'object' && val !== null) {
      const subEntries = Object.entries(val)
        .map(([k, v]) => `<li><strong>${escapeHtml(k)}:</strong> ${escapeHtml(String(v))}</li>`)
        .join('');
      return `<ul class="detail-list">${subEntries}</ul>`;
    }
    return `<p class="detail-value">${escapeHtml(String(val))}</p>`;
  };

  const sections = entries.map(([key, val]) => {
    const label = key.replace(/([A-Z])/g, ' $1').replace(/^./, s => s.toUpperCase()).trim();
    return `
      <div class="detail-section">
        <div class="detail-label">${escapeHtml(label)}</div>
        ${renderValue(val)}
      </div>
    `;
  }).join('');

  return `
    <div class="ai-analysis-section">
      <div class="ai-analysis-header"><i class="fas fa-brain"></i> ${fsbUiHtml('Analysis')}</div>
      ${sections}
    </div>
  `;
}

async function searchMemories() {
  if (typeof memoryManager === 'undefined') return;

  const query = document.getElementById('memorySearchInput')?.value || '';
  const type = document.getElementById('memoryTypeFilter')?.value || '';

  try {
    let results;
    if (query.trim()) {
      const filters = {};
      if (type) filters.type = type;
      results = await memoryManager.search(query, filters, { topN: 50, minScore: 0.05 });
    } else {
      results = await memoryManager.getAll();
      if (type) {
        results = results.filter(m => m.type === type);
      }
    }
    renderMemoryList(results);
  } catch (error) {
    console.error('[Options] Memory search failed:', error);
  }
}

async function consolidateMemories() {
  if (typeof memoryManager === 'undefined') return;

  try {
    showToast('Consolidating memories...', 'info');
    const result = await memoryManager.consolidate();
    showToast(`Consolidated: ${result.merged} merged, ${result.deleted} removed, ${result.total} remaining`, 'success');
    loadMemoryDashboard();
  } catch (error) {
    showToast('Consolidation failed: ' + error.message, 'error');
  }
}

async function exportMemories() {
  if (typeof memoryManager === 'undefined') return;

  try {
    const memories = await memoryManager.getAll();
    const blob = new Blob([JSON.stringify(memories, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `fsb-memories-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Memories exported', 'success');
  } catch (error) {
    showToast('Export failed: ' + error.message, 'error');
  }
}

async function clearAllMemories() {
  if (typeof memoryManager === 'undefined') return;

  if (!confirm(fsbUiLine('Delete ALL memories? This cannot be undone.'))) return;

  try {
    await memoryManager.deleteAll();
    loadMemoryDashboard();
    showToast('All memories cleared', 'info');
  } catch (error) {
    showToast(fsbUiLine('Failed to clear memories: $ERROR$', { error: error.message }), 'error');
  }
}

// Initialize the memory section when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
  setTimeout(initializeMemorySection, 400);
});

// ---------------------------------------------------------------------------
// Phase 228 / Plan 02: FSBDiscoveryUI
//
// Discovery wiring helpers. Exposed on globalThis so tests can drive them
// directly without booting the whole DOMContentLoaded path. The DOM-bound
// event listeners below (provider change, API-key input debounce, refresh
// button click) all delegate into runDiscovery() so behavior is centralized.
//
// Custom endpoints remain on the legacy static/manual flow. LM Studio uses
// this same cancellable discovery path with its base-URL input as the source.
//
// Persistence (chrome.storage.local writes for modelName) is NOT touched by
// this module — Plan 228-03 owns the validation migration.
// ---------------------------------------------------------------------------
(function defineFSBDiscoveryUI(global) {
  'use strict';

  const IN_SCOPE_PROVIDERS = Object.freeze({
    xai: 'apiKey',
    gemini: 'geminiApiKey',
    openai: 'openaiApiKey',
    anthropic: 'anthropicApiKey',
    openrouter: 'openrouterApiKey',
    lmstudio: 'lmstudioBaseUrl'
  });

  // Per-provider debounce timers for API-key input handling.
  const _debounceTimers = {};
  const DEFAULT_DEBOUNCE_MS = 500;
  let _currentModels = [];
  let _currentSearchQuery = '';
  let _discoveryGeneration = 0;
  let _activeDiscoveryRun = null;
  let _hostedReadyState = null;

  function _doc() { return (typeof document !== 'undefined') ? document : null; }

  function _getInputValueForProvider(provider) {
    const inputId = IN_SCOPE_PROVIDERS[provider];
    if (!inputId) return '';
    const doc = _doc();
    if (!doc) return '';
    const el = doc.getElementById(inputId);
    return (el && typeof el.value === 'string') ? el.value.trim() : '';
  }

  function _isLocalProvider(provider) {
    return provider === 'lmstudio';
  }

  function _isHostedProvider(provider) {
    return !!IN_SCOPE_PROVIDERS[provider] && !_isLocalProvider(provider);
  }

  function _clearHostedReadiness() {
    _hostedReadyState = null;
  }

  function _recordHostedReadiness(provider, apiKey, models) {
    _hostedReadyState = {
      provider,
      apiKey,
      modelIds: new Set((models || []).map(model => String(model.id || '')).filter(Boolean))
    };
  }

  function isHostedSelectionReady(provider, modelId) {
    if (!_isHostedProvider(provider) || !_hostedReadyState) return false;
    return _hostedReadyState.provider === provider
      && _hostedReadyState.apiKey === _getInputValueForProvider(provider)
      && _hostedReadyState.modelIds.has(String(modelId || ''));
  }

  function _captureDiscoveryUiState() {
    const doc = _doc();
    if (!doc) return null;
    const select = doc.getElementById('modelName');
    const refresh = doc.getElementById('refreshModelsBtn');
    const status = doc.getElementById('modelDiscoveryStatus');
    const optionSource = select && (select.options || select.children);
    return {
      options: optionSource ? Array.prototype.map.call(optionSource, option => ({
        value: option.value,
        textContent: option.textContent,
        disabled: option.disabled === true
      })) : [],
      value: select ? select.value : '',
      selectDisabled: select ? select.disabled === true : false,
      refreshDisabled: refresh ? refresh.disabled === true : false,
      statusText: status ? status.textContent : '',
      statusHidden: status ? status.hidden === true : true,
      statusClasses: status && status.classList
        ? ['info', 'warning', 'error', 'loading'].filter(name => status.classList.contains(name))
        : []
    };
  }

  function _restoreDiscoveryUiState(snapshot) {
    const doc = _doc();
    if (!doc || !snapshot) return;
    const select = doc.getElementById('modelName');
    const refresh = doc.getElementById('refreshModelsBtn');
    const status = doc.getElementById('modelDiscoveryStatus');
    if (select) {
      select.innerHTML = '';
      snapshot.options.forEach(saved => {
        const option = doc.createElement('option');
        option.value = saved.value;
        option.textContent = saved.textContent;
        option.disabled = saved.disabled;
        select.appendChild(option);
      });
      select.value = snapshot.value;
      select.disabled = snapshot.selectDisabled;
    }
    if (refresh) refresh.disabled = snapshot.refreshDisabled;
    if (status) {
      ['info', 'warning', 'error', 'loading'].forEach(name => status.classList.remove(name));
      snapshot.statusClasses.forEach(name => status.classList.add(name));
      status.textContent = snapshot.statusText;
      status.hidden = snapshot.statusHidden;
      if (snapshot.statusHidden) status.setAttribute('hidden', '');
      else status.removeAttribute('hidden');
    }
  }

  function invalidateDiscovery(options) {
    const activeRun = _activeDiscoveryRun;
    Object.keys(_debounceTimers).forEach(provider => {
      const timer = _debounceTimers[provider];
      if (timer !== null && timer !== undefined) clearTimeout(timer);
      _debounceTimers[provider] = null;
    });
    _discoveryGeneration += 1;
    _activeDiscoveryRun = null;
    _clearHostedReadiness();
    if (options && options.restoreUi === true && activeRun) {
      _restoreDiscoveryUiState(activeRun.snapshot);
    }
  }

  function _isDiscoveryCurrent(generation) {
    return generation === _discoveryGeneration;
  }

  function _cancelledDiscoveryResult(provider) {
    return { ok: false, reason: 'cancelled', provider };
  }

  function setDiscoveryStatus(state) {
    const doc = _doc();
    if (!doc) return;
    const chip = doc.getElementById('modelDiscoveryStatus');
    if (!chip) return;
    const kind = state && state.kind;
    const text = (state && state.text) || '';

    // Reset variant classes
    ['info', 'warning', 'error', 'loading'].forEach(c => chip.classList.remove(c));

    if (kind === 'hidden' || !kind) {
      chip.hidden = true;
      chip.setAttribute('hidden', '');
      chip.textContent = '';
      return;
    }

    chip.classList.add(kind);
    chip.textContent = text;
    chip.hidden = false;
    chip.removeAttribute('hidden');
  }

  function _normalizeModelSearchText(value) {
    return String(value || '')
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  }

  function _tokenizeModelSearch(query) {
    return _normalizeModelSearchText(query)
      .trim()
      .split(/\s+/)
      .filter(Boolean);
  }

  function _modelSearchText(model) {
    if (!model) return '';
    return _normalizeModelSearchText([
      model.id,
      model.displayName,
      model.name,
      model.description,
      model.provider
    ].filter(Boolean).join(' '));
  }

  function filterModelsForSearch(models, query) {
    const list = Array.isArray(models) ? models : [];
    const tokens = _tokenizeModelSearch(query);
    if (!tokens.length) return list.slice();
    return list.filter(model => {
      const haystack = _modelSearchText(model);
      return tokens.every(token => haystack.indexOf(token) !== -1);
    });
  }

  function _renderModelDropdownOptions(models, selectedId, opts) {
    const options = opts || {};
    const doc = _doc();
    if (!doc) return null;
    const sel = doc.getElementById('modelName');
    if (!sel) return null;
    sel.innerHTML = '';
    const list = models || [];
    const hasSearch = _tokenizeModelSearch(_currentSearchQuery).length > 0;

    if (!list.length) {
      const opt = doc.createElement('option');
      opt.value = '';
      fsbUiSet(opt, hasSearch ? 'No models match search' : 'No models available');
      opt.disabled = true;
      sel.appendChild(opt);
      sel.value = '';
      sel.disabled = false;
      return null;
    }

    if (options.requireExplicit === true) {
      const prompt = doc.createElement('option');
      prompt.value = '';
      fsbUiSet(prompt, "Choose a loaded model...");
      prompt.disabled = true;
      sel.appendChild(prompt);
    }

    let chosen = null;
    list.forEach((m, idx) => {
      const opt = doc.createElement('option');
      opt.value = m.id;
      opt.textContent = m.displayName || m.name || m.id;
      sel.appendChild(opt);
      if (selectedId && m.id === selectedId) chosen = m.id;
      if (chosen == null && options.requireExplicit !== true && idx === 0) chosen = m.id;
    });
    sel.value = chosen || '';
    sel.disabled = false;
    return chosen;
  }

  function renderModelDropdown(models, selectedId, opts) {
    _currentModels = (Array.isArray(models) ? models : []).map(m => ({ ...m }));
    // The unified combobox owns search/filtering as a view concern, so the
    // native select always holds the full discovered list here.
    return _renderModelDropdownOptions(_currentModels.slice(), selectedId, opts);
  }

  function applyModelSearch(query, opts) {
    const options = opts || {};
    _currentSearchQuery = String(query || '');
    return _renderModelDropdownOptions(
      filterModelsForSearch(_currentModels, _currentSearchQuery),
      options.previousSelection
    );
  }

  function _setControlsDisabled(disabled) {
    _setControlState({
      modelDisabled: disabled,
      refreshDisabled: disabled,
      testDisabled: disabled
    });
  }

  function _setControlState(state) {
    const doc = _doc();
    if (!doc) return;
    const sel = doc.getElementById('modelName');
    const btn = doc.getElementById('refreshModelsBtn');
    if (sel) sel.disabled = state.modelDisabled === true;
    if (btn) btn.disabled = state.refreshDisabled === true;
    _setTestDisabled(state.testDisabled === true);
  }

  // Save is never locked with it: every setting on the page goes through Save,
  // and saveSettings() refuses a provider that is not ready and says why.
  function _setTestDisabled(disabled) {
    const doc = _doc();
    if (!doc) return;
    const testBtn = doc.getElementById('fullApiTest');
    if (testBtn) testBtn.disabled = !!disabled;
  }

  function handleSelectionChange(provider, modelId) {
    if (_isLocalProvider(provider)) {
      _setTestDisabled(!String(modelId || '').trim());
    }
  }

  function _renderStatePlaceholder(label, state) {
    const options = state || {};
    const doc = _doc();
    if (!doc) return;
    const sel = doc.getElementById('modelName');
    _currentModels = [];
    _currentSearchQuery = '';
    _clearHostedReadiness();
    if (sel) {
      sel.innerHTML = '';
      const opt = doc.createElement('option');
      opt.value = '';
      opt.textContent = label;
      opt.disabled = true;
      sel.appendChild(opt);
      sel.value = '';
    }
    const description = doc.getElementById('modelDescription');
    if (description) fsbUiSet(description, "Select the AI model to use");
    _setControlState({
      modelDisabled: true,
      refreshDisabled: options.refreshDisabled !== false,
      testDisabled: true
    });
    setDiscoveryStatus(options.status || { kind: 'hidden' });
  }

  function _renderMissingApiKey() {
    _renderStatePlaceholder('Provide API key to list models', {
      refreshDisabled: true,
      status: { kind: 'hidden' }
    });
  }

  function _renderLoading() {
    _renderStatePlaceholder('Discovering models...', {
      refreshDisabled: true,
      status: { kind: 'loading', text: 'Discovering models...' }
    });
  }

  function _renderAuthFailed(message) {
    _renderStatePlaceholder('Invalid API key', {
      refreshDisabled: false,
      status: {
        kind: 'error',
        text: 'API key invalid for this provider' + (message ? ' (' + message + ')' : '')
      }
    });
  }

  function _renderHostedFailure(label, message) {
    _renderStatePlaceholder(label, {
      refreshDisabled: false,
      status: { kind: 'error', text: message }
    });
  }

  function _renderLocalFailure(message) {
    _renderStatePlaceholder('No compatible LM Studio models available', {
      refreshDisabled: false,
      status: {
        kind: 'error',
        text: message || 'Start LM Studio, load a chat model, and refresh the model list'
      }
    });
  }

  /**
   * runDiscovery(provider, opts?)
   *  opts.previousSelection-> id to retain in the rendered dropdown if present
   */
  async function runDiscovery(provider, opts) {
    if (globalThis.FsbPlatform?.caps?.builtInAI === false) return;
    const options = opts || {};
    if (!IN_SCOPE_PROVIDERS[provider]) {
      // Out-of-scope provider — do nothing; legacy updateModelOptions handles it.
      return { ok: false, reason: 'out-of-scope', provider };
    }
    const priorSnapshot = _activeDiscoveryRun && _activeDiscoveryRun.snapshot;
    const generation = _discoveryGeneration + 1;
    _discoveryGeneration = generation;
    _activeDiscoveryRun = {
      generation,
      snapshot: priorSnapshot || _captureDiscoveryUiState()
    };

    try {
      const localProvider = _isLocalProvider(provider);
      const inputValue = _getInputValueForProvider(provider);
      const apiKey = localProvider ? '' : inputValue;
      const baseUrl = localProvider ? (inputValue || 'http://localhost:1234') : '';
      if (!localProvider && !apiKey) {
        _renderMissingApiKey();
        return { ok: false, reason: 'missing-api-key', provider };
      }

      if (typeof global.discoverModels !== 'function') {
        if (localProvider) {
          _renderLocalFailure('LM Studio model discovery is unavailable');
        } else {
          _renderHostedFailure('Couldn\'t load models', 'Model discovery is unavailable');
        }
        return { ok: false, reason: 'discovery-unavailable', provider };
      }

      _renderLoading();

      let result;
      try {
        result = await global.discoverModels(
          provider,
          apiKey,
          localProvider ? { baseUrl: baseUrl } : { bypassCache: true }
        );
      } catch (err) {
        if (!_isDiscoveryCurrent(generation)) return _cancelledDiscoveryResult(provider);
        if (localProvider) {
          _renderLocalFailure('Could not connect to LM Studio');
        } else {
          _renderHostedFailure('Couldn\'t load models', 'Could not load models from this provider');
        }
        return { ok: false, reason: 'network-failed', provider, message: String(err && err.message || err) };
      }

      if (!_isDiscoveryCurrent(generation)) return _cancelledDiscoveryResult(provider);

      if (result && result.ok) {
        if (!localProvider && result.source === 'cache') {
          _renderHostedFailure('Couldn\'t load models', 'Could not refresh the provider model list');
          return { ok: false, reason: 'cached-result-rejected', provider };
        }
        const list = (result.models || []).map(m => ({
          id: m.id,
          displayName: m.displayName || m.name || m.id,
          name: m.name,
          description: m.description,
          provider
        }));
        if (!list.length) {
          if (localProvider) {
            _renderLocalFailure('No compatible chat models are loaded in LM Studio');
          } else {
            _renderHostedFailure('No available models', 'The provider returned no available text models');
          }
          return { ok: false, reason: 'empty-response', provider };
        }
        const previousSelectionPresent = !!options.previousSelection
          && list.some(model => String(model.id) === String(options.previousSelection));
        const requiresExplicitSelection = localProvider
          && list.length > 1
          && !previousSelectionPresent;
        const chosen = renderModelDropdown(
          list,
          options.previousSelection,
          {
            requireExplicit: requiresExplicitSelection
          }
        );
        _setControlsDisabled(false);
        if (requiresExplicitSelection) _setTestDisabled(true);
        if (!localProvider) _recordHostedReadiness(provider, apiKey, list);
        const text = list.length + ' models discovered';
        if (localProvider && options.previousSelection && !previousSelectionPresent) {
          setDiscoveryStatus({
            kind: 'warning',
            text: 'The saved LM Studio model is unavailable. Choose a loaded model and save.'
          });
        } else if (localProvider && !options.previousSelection && list.length > 1) {
          setDiscoveryStatus({
            kind: 'warning',
            text: list.length + ' models discovered — choose one and save'
          });
        } else {
          setDiscoveryStatus({ kind: 'info', text });
        }
        return Object.assign({}, result, {
          selectedModel: chosen || '',
          previousSelectionPresent: previousSelectionPresent
        });
      }

      // Failure path
      const reason = result && result.reason;
      if (localProvider) {
        _renderLocalFailure(
          reason === 'empty-response'
            ? 'No compatible chat models are loaded in LM Studio'
            : (result && result.message) || 'Could not connect to LM Studio'
        );
        return result;
      }
      if (reason === 'auth-failed') {
        _renderAuthFailed(result && result.message);
        return result;
      }
      if (reason === 'empty-response') {
        _renderHostedFailure('No available models', 'The provider returned no available text models');
        return result;
      }
      if (reason === 'missing-api-key') {
        _renderMissingApiKey();
        return result;
      }
      _renderHostedFailure(
        'Couldn\'t load models',
        reason === 'timeout'
          ? 'Model discovery timed out. Refresh to try again.'
          : 'Could not load models from this provider'
      );
      return result || { ok: false, reason: 'unknown', provider };
    } finally {
      if (_activeDiscoveryRun && _activeDiscoveryRun.generation === generation) {
        _activeDiscoveryRun = null;
      }
    }
  }

  function scheduleDiscoveryFromKeyChange(provider, opts) {
    if (!IN_SCOPE_PROVIDERS[provider]) return;
    const doc = _doc();
    const activeProvider = doc && doc.getElementById('modelProvider');
    if (providerPanelState.providerKind !== 'api'
        || !activeProvider
        || activeProvider.value !== provider) {
      return;
    }
    const wait = (opts && typeof opts.debounceMs === 'number') ? opts.debounceMs : DEFAULT_DEBOUNCE_MS;
    invalidateDiscovery();
    if (_isHostedProvider(provider) && !_getInputValueForProvider(provider)) {
      _renderMissingApiKey();
      return;
    }
    _renderLoading();
    _debounceTimers[provider] = setTimeout(() => {
      _debounceTimers[provider] = null;
      const currentDoc = _doc();
      const currentProvider = currentDoc && currentDoc.getElementById('modelProvider');
      if (providerPanelState.providerKind !== 'api'
          || !currentProvider
          || currentProvider.value !== provider) {
        return;
      }
      runDiscovery(provider);
    }, wait);
  }

  const api = {
    IN_SCOPE_PROVIDERS,
    runDiscovery,
    invalidateDiscovery,
    scheduleDiscoveryFromKeyChange,
    setDiscoveryStatus,
    setControlsDisabled: _setControlsDisabled,
    isHostedSelectionReady,
    handleSelectionChange,
    renderModelDropdown,
    applyModelSearch,
    filterModelsForSearch
  };

  global.FSBDiscoveryUI = api;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this));

/**
 * FSBModelCombobox — a searchable, keyboard-navigable dropdown rendered as a
 * view over the native <select id="modelName"> (kept in the DOM but visually
 * hidden as the value source of truth). It unifies the former separate search
 * input + select into one control and highlights the matched search term in
 * the result list.
 *
 * The native select stays canonical: discovery (FSBDiscoveryUI) and the legacy
 * lmstudio/custom flow keep writing <option>s into it. A MutationObserver
 * mirrors those changes into the popup; committing a pick writes back to the
 * select and dispatches a native 'change' event so existing listeners fire.
 */
(function defineFSBModelCombobox(global) {
  'use strict';

  let _root = null;
  let _input = null;
  let _toggle = null;
  let _listbox = null;
  let _select = null;
  let _observer = null;
  let _initialized = false;

  let _open = false;
  let _searching = false;   // true once the user types; gates view-only filtering
  let _activeIndex = -1;    // index into _optionEls
  let _optionEls = [];      // rendered selectable <li> elements

  function _doc() { return (typeof document !== 'undefined') ? document : null; }

  function _normalize(value) {
    return String(value || '')
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  }

  function _tokenize(query) {
    return _normalize(query).trim().split(/\s+/).filter(Boolean);
  }

  function _escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  // Wrap occurrences of the search tokens in <mark> for a subtle orange accent.
  // Falls back to plain (escaped) text whenever normalization changes the
  // string length, which would misalign match indices against the original.
  function _highlight(text, tokens) {
    const original = String(text || '');
    if (!tokens.length) return _escapeHtml(original);
    const norm = _normalize(original);
    if (norm.length !== original.length) return _escapeHtml(original);

    const ranges = [];
    tokens.forEach((token) => {
      if (!token) return;
      let from = 0;
      let idx;
      while ((idx = norm.indexOf(token, from)) !== -1) {
        ranges.push([idx, idx + token.length]);
        from = idx + token.length;
      }
    });
    if (!ranges.length) return _escapeHtml(original);

    ranges.sort((a, b) => a[0] - b[0]);
    const merged = [];
    ranges.forEach((range) => {
      const last = merged[merged.length - 1];
      if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
      else merged.push(range.slice());
    });

    let out = '';
    let cursor = 0;
    merged.forEach((pair) => {
      out += _escapeHtml(original.slice(cursor, pair[0]));
      out += '<mark class="model-combobox__hl">' + _escapeHtml(original.slice(pair[0], pair[1])) + '</mark>';
      cursor = pair[1];
    });
    out += _escapeHtml(original.slice(cursor));
    return out;
  }

  function _selectedOption() {
    if (!_select) return null;
    const idx = _select.selectedIndex;
    return idx >= 0 ? _select.options[idx] : null;
  }

  // Render the popup list from the native select's current options.
  function _render() {
    if (!_select || !_listbox) return;
    const doc = _doc();
    if (!doc) return;
    const tokens = _searching ? _tokenize(_input.value) : [];
    const options = Array.from(_select.options || []);

    _listbox.innerHTML = '';
    _optionEls = [];
    let selectableShown = 0;

    options.forEach((opt) => {
      const value = opt.value;
      const label = opt.textContent || '';
      // Options with an empty value are status rows (loading / auth / empty
      // states), not real choices. Show them only when not actively searching.
      if (value === '') {
        if (_searching) return;
        const status = doc.createElement('li');
        status.className = 'model-combobox__status';
        status.setAttribute('role', 'presentation');
        status.textContent = label;
        _listbox.appendChild(status);
        return;
      }

      if (tokens.length) {
        const haystack = _normalize(label + ' ' + value);
        if (!tokens.every((t) => haystack.indexOf(t) !== -1)) return;
      }

      const li = doc.createElement('li');
      li.className = 'model-combobox__option';
      li.setAttribute('role', 'option');
      li.id = 'modelOption-' + _optionEls.length;
      li.dataset.value = value;
      li.innerHTML = _highlight(label, tokens);
      const isSelected = value === _select.value;
      li.setAttribute('aria-selected', isSelected ? 'true' : 'false');
      if (isSelected) li.classList.add('is-selected');
      _listbox.appendChild(li);
      _optionEls.push(li);
      selectableShown += 1;
    });

    if (_searching && selectableShown === 0) {
      const empty = doc.createElement('li');
      empty.className = 'model-combobox__status';
      empty.setAttribute('role', 'presentation');
      fsbUiSet(empty, "No models match");
      _listbox.appendChild(empty);
    }

    _setActive(_defaultActiveIndex());
  }

  function _defaultActiveIndex() {
    const selectedIdx = _optionEls.findIndex((li) => li.dataset.value === _select.value);
    if (selectedIdx !== -1) return selectedIdx;
    return _optionEls.length ? 0 : -1;
  }

  function _setActive(index) {
    _activeIndex = -1;
    _optionEls.forEach((li, i) => {
      const on = i === index;
      li.classList.toggle('is-active', on);
      if (on) {
        _activeIndex = i;
        if (_input) _input.setAttribute('aria-activedescendant', li.id);
      }
    });
    if (_activeIndex === -1 && _input) _input.removeAttribute('aria-activedescendant');
  }

  function _moveActive(delta) {
    if (!_optionEls.length) return;
    let i = _activeIndex === -1 ? _defaultActiveIndex() : _activeIndex;
    i = (i + delta + _optionEls.length) % _optionEls.length;
    _setActive(i);
    _scrollActiveIntoView();
  }

  function _scrollActiveIntoView() {
    if (_activeIndex < 0) return;
    const li = _optionEls[_activeIndex];
    if (li && typeof li.scrollIntoView === 'function') li.scrollIntoView({ block: 'nearest' });
  }

  // Mirror the selected option's label into the input (display mode). Only runs
  // when the popup is closed, so it never clobbers an in-progress search query.
  function _syncDisplay() {
    if (!_input || !_select || _open) return;
    const opt = _selectedOption();
    _input.value = opt ? (opt.textContent || '') : '';
  }

  function _syncDisabled() {
    if (!_select || !_root) return;
    const disabled = !!_select.disabled;
    if (_input) _input.disabled = disabled;
    if (_toggle) _toggle.disabled = disabled;
    _root.classList.toggle('is-disabled', disabled);
    if (disabled && _open) _close();
  }

  function _openList() {
    if (_open || !_select || _select.disabled) return;
    _open = true;
    _searching = false;
    if (_input) _input.value = ''; // clean search field; selection shown in-list + restored on close
    _root.classList.add('is-open');
    _listbox.hidden = false;
    _input.setAttribute('aria-expanded', 'true');
    _render();
    _scrollActiveIntoView();
  }

  function _close() {
    if (!_open) return;
    _open = false;
    _searching = false;
    _root.classList.remove('is-open');
    _listbox.hidden = true;
    _input.setAttribute('aria-expanded', 'false');
    _input.removeAttribute('aria-activedescendant');
    _syncDisplay();
  }

  function _commit(value) {
    if (value == null) return;
    if (_select.value !== value) {
      _select.value = value;
      _select.dispatchEvent(new Event('change', { bubbles: true }));
    }
    _close();
  }

  function _onKeydown(e) {
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        if (!_open) _openList();
        else _moveActive(1);
        break;
      case 'ArrowUp':
        e.preventDefault();
        if (!_open) _openList();
        else _moveActive(-1);
        break;
      case 'Enter':
        if (_open && _activeIndex >= 0 && _optionEls[_activeIndex]) {
          e.preventDefault();
          _commit(_optionEls[_activeIndex].dataset.value);
        }
        break;
      case 'Escape':
        if (_open) {
          e.preventDefault();
          _close();
        }
        break;
      case 'Home':
        if (_open && _optionEls.length) {
          e.preventDefault();
          _setActive(0);
          _scrollActiveIntoView();
        }
        break;
      case 'End':
        if (_open && _optionEls.length) {
          e.preventDefault();
          _setActive(_optionEls.length - 1);
          _scrollActiveIntoView();
        }
        break;
      case 'Tab':
        if (_open) _close();
        break;
      default:
        break;
    }
  }

  function _onMutation() {
    _syncDisabled();
    if (_open) _render();
    else _syncDisplay();
  }

  function init() {
    if (_initialized) return;
    const doc = _doc();
    if (!doc) return;
    _root = doc.getElementById('modelCombobox');
    _input = doc.getElementById('modelSearch');
    _toggle = doc.getElementById('modelComboboxToggle');
    _listbox = doc.getElementById('modelListbox');
    _select = doc.getElementById('modelName');
    if (!_root || !_input || !_listbox || !_select) return;
    _initialized = true;

    _input.addEventListener('focus', () => {
      if (_select.disabled) return;
      _openList();
    });
    _input.addEventListener('click', () => {
      if (_select.disabled) return;
      if (!_open) _openList();
    });
    _input.addEventListener('input', () => {
      _searching = true;
      if (!_open) _openList();
      else _render();
    });
    _input.addEventListener('keydown', _onKeydown);
    _input.addEventListener('blur', () => { _close(); });

    // Keep focus on the input while interacting with the popup / chevron so the
    // blur-to-close handler doesn't fire before a click can commit a choice.
    _listbox.addEventListener('mousedown', (e) => { e.preventDefault(); });
    _listbox.addEventListener('click', (e) => {
      const li = e.target.closest ? e.target.closest('.model-combobox__option') : null;
      if (!li || !_listbox.contains(li)) return;
      _commit(li.dataset.value);
    });

    if (_toggle) {
      _toggle.addEventListener('mousedown', (e) => { e.preventDefault(); });
      _toggle.addEventListener('click', () => {
        if (_select.disabled) return;
        if (_open) {
          _close();
        } else {
          _input.focus();
          _openList();
        }
      });
    }

    _select.addEventListener('change', () => { if (!_searching) _syncDisplay(); });

    if (typeof MutationObserver === 'function') {
      _observer = new MutationObserver(_onMutation);
      _observer.observe(_select, { childList: true, attributes: true, attributeFilter: ['disabled'] });
    }

    _syncDisabled();
    _syncDisplay();
  }

  // Re-sync the visible state after the select's value is set programmatically
  // (e.g. loadSettings), which fires neither 'change' nor a DOM mutation.
  function refresh() {
    if (!_initialized) return;
    _syncDisabled();
    if (_open) _render();
    else _syncDisplay();
  }

  global.FSBModelCombobox = { init, refresh };
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this));

/**
 * FSBSettingsSync (Phase 66.1, D-16): keeps an open Control Panel in step with
 * settings written to chrome.storage.local from outside it, such as the MCP
 * settings tool or a second panel tab.
 *
 * - The guarantee is the Save-time filter. filterForSave drops every schema
 *   key that changed in storage since the last load or save and that the user
 *   has not touched, so the whole-form Save never writes an old value back.
 * - Untouched fields that have a refresh mapping are shown in place with the
 *   statements the load path uses, together with their persisted baselines.
 *   The provider group is refreshed without model discovery or any network
 *   call; listing more models stays an explicit Refresh by the user.
 * - The panel's own writes are recorded, only for values that change storage,
 *   so their onChanged echo is not mistaken for an external change.
 * - Secret and endpoint inputs are never refreshed, and values are never logged.
 *
 * Pure at load: nothing is installed until setupEventListeners calls attach().
 */
(function (global) {
  'use strict';

  const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

  const PROVIDER_GROUP_KEYS = Object.freeze(['providerKind', 'agentProviderId', 'modelProvider', 'modelName']);

  // Control ids that edit a schema key under another name. Any other control
  // whose id is itself a schema key edits that key. #modelSearch is left out on
  // purpose: it only filters the model list, and a committed choice fires
  // change on #modelName itself, so typing a filter is not an edit.
  const ELEMENT_KEY_ALIASES = Object.freeze({
    maxIterationsSlider: 'maxIterations',
    elementCacheSizePreset: 'elementCacheSize',
    elementCacheSizeCustom: 'elementCacheSize',
    fsbAgentCapReset: 'fsbAgentCap',
    fsbTriggerCapReset: 'fsbTriggerCap'
  });

  // Controls that save their key the moment they change, outside Save. They
  // never hold an unsaved edit, so an edit there marks nothing touched and the
  // control keeps following writes made outside the panel. The Vault page's
  // two switches are saved by ui/vault-page.js as they change.
  const IMMEDIATE_WRITE_IDS = Object.freeze([
    'fsbTelemetryOptOut', 'fsbFailureDiagnosticsOptOut', 'enableLogin', 'enableSavedPayments', 'fsbBackgroundRenderingEnabled',
    'fsbIconOpensSearch'
  ]);

  // Buttons that change a value on click without an input or change event.
  const CLICK_EDIT_SELECTOR = '#fsbAgentCapReset, #fsbTriggerCapReset';

  const PROVIDER_CHANGED_STATUS = 'Provider changed outside this panel. Refresh models to list more.';
  const SELF_WRITE_QUEUE_LIMIT = 8;

  const touched = new Set();
  const pending = new Set();
  const selfWrites = new Map();
  let lastKnown = new Map();
  let attached = false;

  function getSchema() {
    const schema = global.FsbSettingsSchema;
    return schema && typeof schema.get === 'function' && typeof schema.isWritable === 'function'
      ? schema
      : null;
  }

  function isSchemaKey(key) {
    const schema = getSchema();
    return !!(schema && typeof key === 'string' && key !== '' && schema.get(key));
  }

  function isWritableKey(key) {
    const schema = getSchema();
    return isSchemaKey(key) && schema.isWritable(key) === true;
  }

  function isProviderKey(key) {
    return PROVIDER_GROUP_KEYS.indexOf(key) !== -1;
  }

  // JSON-equality token; settings are plain JSON values.
  function serialize(value) {
    if (value === undefined) return '#undefined';
    try {
      const text = JSON.stringify(value);
      return text === undefined ? '#undefined' : text;
    } catch (_error) {
      return '#unserializable';
    }
  }

  function warnRefreshFailed() {
    if (typeof console !== 'undefined' && console && typeof console.warn === 'function') {
      console.warn('[FSB] Settings sync could not refresh a control panel field');
    }
  }

  function keyForElementId(id) {
    if (typeof id !== 'string' || id === '') return null;
    const key = hasOwn(ELEMENT_KEY_ALIASES, id) ? ELEMENT_KEY_ALIASES[id] : id;
    return isSchemaKey(key) ? key : null;
  }

  function noteTouched(key) {
    if (!isSchemaKey(key)) return;
    if (isProviderKey(key)) {
      PROVIDER_GROUP_KEYS.forEach((providerKey) => touched.add(providerKey));
      return;
    }
    touched.add(key);
  }

  // Record a value the panel is about to write, but only when it differs from
  // what storage will hold just before the write lands. An unchanged value
  // produces no onChanged echo, so a record for it could later swallow a real
  // external change back to that value. Returns what it recorded, for
  // dropSelfWrites.
  function noteSelfWrite(values) {
    const recorded = [];
    if (!values || typeof values !== 'object' || !getSchema()) return recorded;
    Object.keys(values).forEach((key) => {
      if (!isSchemaKey(key)) return;
      const token = serialize(values[key]);
      const queue = selfWrites.get(key);
      const expected = queue && queue.length > 0
        ? queue[queue.length - 1]
        : (lastKnown.has(key) ? lastKnown.get(key) : null);
      if (expected !== null && expected === token) return;
      recorded.push([key, token]);
      if (queue) {
        queue.push(token);
        if (queue.length > SELF_WRITE_QUEUE_LIMIT) queue.shift();
      } else {
        selfWrites.set(key, [token]);
      }
    });
    return recorded;
  }

  // Storage refused the write, so it has no echo. A record left behind would
  // swallow the next external change to the same value.
  function dropSelfWrites(recorded) {
    recorded.forEach(([key, token]) => {
      const queue = selfWrites.get(key);
      const at = queue ? queue.lastIndexOf(token) : -1;
      if (at === -1) return;
      queue.splice(at, 1);
      if (queue.length === 0) selfWrites.delete(key);
    });
  }

  function hasFieldRefresher(key) {
    return isProviderKey(key) || hasOwn(FIELD_REFRESHERS, key);
  }

  function noteStorageChanges(changes, area) {
    const apply = {};
    if (area !== 'local' || !changes || typeof changes !== 'object' || !getSchema()) return { apply };
    Object.keys(changes).forEach((key) => {
      if (!isSchemaKey(key)) return;
      const change = changes[key];
      const hasNewValue = !!change && typeof change === 'object' && hasOwn(change, 'newValue');
      const value = hasNewValue ? change.newValue : undefined;
      const token = serialize(value);
      if (hasNewValue) lastKnown.set(key, token);
      else lastKnown.delete(key);

      const queue = selfWrites.get(key);
      const at = queue ? queue.indexOf(token) : -1;
      if (at !== -1) {
        queue.splice(0, at + 1);
        if (queue.length === 0) selfWrites.delete(key);
        return;
      }

      pending.add(key);
      if (!touched.has(key) && isWritableKey(key) && hasFieldRefresher(key)) apply[key] = value;
    });
    return { apply };
  }

  function filterForSave(toWrite) {
    const dropped = [];
    if (!toWrite || typeof toWrite !== 'object' || !getSchema()) return dropped;
    pending.forEach((key) => {
      if (touched.has(key) || !hasOwn(toWrite, key)) return;
      delete toWrite[key];
      dropped.push(key);
    });
    return dropped;
  }

  // True when the next Save writes the provider group: the user edited it, or
  // nothing outside the panel changed it since the last load or save. False
  // means filterForSave will leave the changed provider keys out, so the Save
  // cannot change the stored provider selection.
  function willWriteProviderGroup() {
    if (!getSchema()) return true;
    if (PROVIDER_GROUP_KEYS.some((key) => touched.has(key))) return true;
    return !PROVIDER_GROUP_KEYS.some((key) => pending.has(key));
  }

  // touchedAtSave: the touched keys when Save was clicked. Only those are
  // cleared, so a field first edited while the storage write was in flight
  // stays touched. Without it every touched mark is cleared.
  function noteSaved(writtenKeys, touchedAtSave) {
    if (Array.isArray(touchedAtSave)) touchedAtSave.forEach((key) => touched.delete(key));
    else touched.clear();
    if (Array.isArray(writtenKeys)) writtenKeys.forEach((key) => pending.delete(key));
  }

  function reset(snapshot) {
    touched.clear();
    pending.clear();
    selfWrites.clear();
    lastKnown = new Map();
    if (!snapshot || typeof snapshot !== 'object' || !getSchema()) return;
    Object.keys(snapshot).forEach((key) => {
      if (isSchemaKey(key)) lastKnown.set(key, serialize(snapshot[key]));
    });
  }

  // Key names only, never values.
  function inspect() {
    return {
      touched: Array.from(touched),
      pending: Array.from(pending),
      selfWriteKeys: Array.from(selfWrites.keys()),
      lastKnownKeys: Array.from(lastKnown.keys())
    };
  }

  // A removed key shows its default, as the load path merges defaultSettings.
  function effectiveValue(key, value) {
    if (value !== undefined && value !== null) return value;
    if (key === 'fsbAgentCap' && typeof fsbRecommendedAgentCap === 'number') return fsbRecommendedAgentCap;
    if (typeof defaultSettings === 'object' && defaultSettings !== null && hasOwn(defaultSettings, key)) {
      return defaultSettings[key];
    }
    const schema = getSchema();
    const entry = schema ? schema.get(key) : null;
    return entry && (typeof entry.default !== 'object' || entry.default === null) ? entry.default : undefined;
  }

  function getDefaultDeps() {
    const ui = () => global.FSBDiscoveryUI;
    return {
      getElement: (id) => (typeof document !== 'undefined' && document && typeof document.getElementById === 'function'
        ? document.getElementById(id)
        : null),
      refreshStepper: (input) => {
        if (input && typeof input.closest === 'function' && typeof refreshStepper === 'function') refreshStepper(input);
      },
      setAgentCap: (value) => {
        if (typeof setAgentCapControlValue === 'function') setAgentCapControlValue(value);
      },
      setPersistedVoiceInputEnabled: (value) => {
        persistedVoiceInputEnabled = value;
      },
      getProviderState: () => (typeof providerPanelState === 'object' ? providerPanelState : null),
      getPersistedProviderSelection: () => persistedProviderSelection,
      setPersistedProviderSelection: (selection) => {
        persistedProviderSelection = selection;
      },
      normalizeProviderSettings: (selection) => {
        const helper = typeof getProviderPanelHelper === 'function' ? getProviderPanelHelper() : null;
        return helper ? helper.normalizeSettings(selection) : null;
      },
      // Cancels any list request or debounce for the old provider so it cannot
      // repopulate the model select later; restoreUi puts back the controls an
      // in-flight request had disabled. No request is started.
      invalidateDiscovery: () => {
        if (typeof invalidateProviderDiscovery === 'function') invalidateProviderDiscovery(true);
      },
      updateApiKeyVisibility: (provider) => {
        if (typeof updateApiKeyVisibility === 'function') updateApiKeyVisibility(provider);
      },
      updateModelDescription: (text) => {
        if (typeof updateModelDescription === 'function') updateModelDescription(text);
      },
      setDiscoveryStatus: (status) => {
        const discoveryUi = ui();
        if (discoveryUi && typeof discoveryUi.setDiscoveryStatus === 'function') discoveryUi.setDiscoveryStatus(status);
      },
      setControlsDisabled: (disabled) => {
        const discoveryUi = ui();
        if (discoveryUi && typeof discoveryUi.setControlsDisabled === 'function') discoveryUi.setControlsDisabled(disabled);
      },
      refreshCombobox: () => {
        const combobox = global.FSBModelCombobox;
        if (combobox && typeof combobox.refresh === 'function') combobox.refresh();
      },
      renderProviderKind: () => {
        if (typeof renderProviderKind === 'function') renderProviderKind();
      },
      syncSelectLabels: () => {
        if (typeof syncFsbSelectLabels === 'function') syncFsbSelectLabels();
      },
      createOption: () => (typeof document !== 'undefined' && document && typeof document.createElement === 'function'
        ? document.createElement('option')
        : null)
    };
  }

  function resolveDeps(overrides) {
    const deps = getDefaultDeps();
    if (overrides && typeof overrides === 'object') {
      Object.keys(deps).forEach((name) => {
        if (typeof overrides[name] === 'function') deps[name] = overrides[name];
      });
    }
    return deps;
  }

  function setControlValue(deps, id, value) {
    const el = deps.getElement(id);
    if (el) el.value = value;
  }

  function setControlText(deps, id, text) {
    const el = deps.getElement(id);
    if (el) el.textContent = text;
  }

  function setControlChecked(deps, id, checked) {
    const el = deps.getElement(id);
    if (el) el.checked = checked;
  }

  function refreshStepperFor(deps, id) {
    const el = deps.getElement(id);
    if (el) deps.refreshStepper(el);
  }

  // One refresher per writable non-provider key, mirroring the load path. A
  // refresher returns true when the custom-select labels need a re-sync.
  const FIELD_REFRESHERS = Object.freeze({
    maxIterations: (value, deps) => {
      const maxIter = value || 100;
      setControlValue(deps, 'maxIterations', maxIter);
      setControlValue(deps, 'maxIterationsSlider', maxIter);
      setControlText(deps, 'maxIterationsDisplay', maxIter);
      refreshStepperFor(deps, 'maxIterationsSlider');
    },
    debugMode: (value, deps) => setControlChecked(deps, 'debugMode', value === true),
    elementCacheSize: (value, deps) => {
      const cacheSize = value || 200;
      setControlValue(deps, 'elementCacheSize', cacheSize);
      setControlText(deps, 'elementCacheSizeDisplay', cacheSize);
      const preset = deps.getElement('elementCacheSizePreset');
      if (!preset) return false;
      const customWrap = deps.getElement('elementCacheSizeCustomWrap');
      const presetOption = typeof preset.querySelector === 'function'
        ? preset.querySelector('option[value="' + Number(cacheSize) + '"]')
        : null;
      if (presetOption) {
        preset.value = String(cacheSize);
        if (customWrap) customWrap.style.display = 'none';
      } else {
        preset.value = 'custom';
        if (customWrap) customWrap.style.display = '';
        setControlValue(deps, 'elementCacheSizeCustom', cacheSize);
        refreshStepperFor(deps, 'elementCacheSizeCustom');
      }
      return true;
    },
    animatedActionHighlights: (value, deps) => setControlChecked(deps, 'animatedActionHighlights', value !== false),
    // The Vault page's lists follow the vault, not these switches, so a
    // refresh only moves the checkbox; ui/vault-page.js follows the same
    // change and hides its "turned on by FSB" note when one goes off.
    enableLogin: (value, deps) => setControlChecked(deps, 'enableLogin', value === true),
    enableSavedPayments: (value, deps) => setControlChecked(deps, 'enableSavedPayments', value === true),
    sttProvider: (value, deps) => {
      setControlValue(deps, 'sttProvider', normalizeSttProvider(value));
      // One this browser does not offer reads as Automatic (configureNativeVoiceInput).
      const select = deps.getElement('sttProvider');
      if (select && select.selectedIndex < 0) select.value = 'auto';
      return true;
    },
    voiceInputEnabled: (value, deps) => {
      const enabled = value === true;
      setControlChecked(deps, 'voiceInputEnabled', enabled);
      deps.setPersistedVoiceInputEnabled(enabled);
    },
    voiceContinuous: (value, deps) => setControlChecked(deps, 'voiceContinuous', value === true),
    fsbAgentCap: (value, deps) => deps.setAgentCap(value),
    fsbTriggerCap: (value, deps) => {
      let triggerCapValue = (typeof value === 'number' && Number.isFinite(value)) ? value : 8;
      if (triggerCapValue < 1) triggerCapValue = 1;
      if (triggerCapValue > 64) triggerCapValue = 64;
      triggerCapValue = Math.floor(triggerCapValue);
      setControlValue(deps, 'fsbTriggerCap', String(triggerCapValue));
      setControlText(deps, 'fsbTriggerCapDisplay', String(triggerCapValue));
      refreshStepperFor(deps, 'fsbTriggerCap');
    },
    fsbChangeReportsEnabled: (value, deps) => setControlChecked(deps, 'fsbChangeReportsEnabled', value !== false),
    fsbMcpSessionRecordingEnabled: (value, deps) => setControlChecked(deps, 'fsbMcpSessionRecordingEnabled', value !== false),
    fsbMcpSessionRetentionDays: (value, deps) => {
      const days = typeof clampMcpSessionRetentionDays === 'function' ? clampMcpSessionRetentionDays(value) : value;
      setControlValue(deps, 'fsbMcpSessionRetentionDays', String(days));
      refreshStepperFor(deps, 'fsbMcpSessionRetentionDays');
    },
    fsbPageRecordingEnabled: (value, deps) => setControlChecked(deps, 'fsbPageRecordingEnabled', value !== false),
    fsbBackgroundRenderingEnabled: (value, deps) => setControlChecked(deps, 'fsbBackgroundRenderingEnabled', value !== false),
    fsbIconOpensSearch: (value, deps) => setControlChecked(deps, 'fsbIconOpensSearch', value !== false),
    fsbFailureDiagnosticsOptOut: (value, deps) => {
      const off = globalThis.FsbEnterpriseMode?.current?.values.fsbFailureDiagnosticsOptOut ?? value;
      setControlChecked(deps, 'fsbFailureDiagnosticsOptOut', off !== true);
    },
    fsbTelemetryOptOut: (value, deps) => {
      // Inverse toggle: checked means telemetry is on.
      const toggle = deps.getElement('fsbTelemetryOptOut');
      if (!toggle) return;
      toggle.checked = (globalThis.FsbEnterpriseMode?.current?.values.fsbTelemetryOptOut ?? value) !== true;
    }
  });

  function selectHasOption(select, value) {
    const list = select.options || select.children || [];
    for (let i = 0; i < list.length; i += 1) {
      if (list[i] && list[i].value === value) return true;
    }
    return false;
  }

  // Shows an external provider-group write the way the panel would show a
  // stored selection, without listing models: the stored model becomes the
  // model select's choice (the only option when the provider changed), and the
  // persisted baseline follows so the hosted Save gate sees it as unchanged.
  function refreshProviderGroup(changes, deps) {
    const state = deps.getProviderState();
    if (!state || typeof state !== 'object') return;
    const persisted = deps.getPersistedProviderSelection() || {};
    const previousModelProvider = state.modelProvider;
    const reselection = state.requiresProviderReselection === true;
    const next = {
      providerKind: reselection ? 'agent' : state.providerKind,
      modelProvider: state.modelProvider,
      agentProviderId: reselection && state.retiredAgentProviderId
        ? state.retiredAgentProviderId
        : state.agentProviderId,
      modelName: typeof persisted.modelName === 'string' ? persisted.modelName : ''
    };
    PROVIDER_GROUP_KEYS.forEach((key) => {
      if (hasOwn(changes, key)) next[key] = effectiveValue(key, changes[key]);
    });
    if (typeof next.modelName !== 'string') next.modelName = '';

    const normalized = deps.normalizeProviderSettings(next) || {
      providerKind: next.providerKind,
      modelProvider: next.modelProvider,
      agentProviderId: next.agentProviderId,
      requiresProviderReselection: false,
      retiredAgentProviderId: ''
    };

    deps.invalidateDiscovery();

    state.providerKind = normalized.providerKind;
    state.modelProvider = normalized.modelProvider;
    state.agentProviderId = normalized.agentProviderId;
    state.requiresProviderReselection = normalized.requiresProviderReselection === true;
    state.retiredAgentProviderId = normalized.retiredAgentProviderId || '';

    let activeProviderId = state.modelProvider;
    if (state.requiresProviderReselection) activeProviderId = '';
    else if (state.providerKind === 'agent') activeProviderId = state.agentProviderId;
    const providerSelect = deps.getElement('modelProvider');
    if (providerSelect) providerSelect.value = activeProviderId;

    const providerChanged = state.modelProvider !== previousModelProvider;
    const modelSelect = deps.getElement('modelName');
    if (modelSelect) {
      if (providerChanged) modelSelect.innerHTML = '';
      if (next.modelName) {
        if (!selectHasOption(modelSelect, next.modelName)) {
          const option = deps.createOption();
          if (option) {
            option.value = next.modelName;
            option.textContent = next.modelName;
            modelSelect.appendChild(option);
          }
        }
        modelSelect.value = next.modelName;
      }
    }

    deps.updateApiKeyVisibility(state.modelProvider);
    if (providerChanged) {
      deps.updateModelDescription('');
      deps.setControlsDisabled(false);
      deps.setDiscoveryStatus({ kind: 'info', text: fsbUiLine(PROVIDER_CHANGED_STATUS) });
    }
    deps.refreshCombobox();
    deps.renderProviderKind();
    deps.syncSelectLabels();

    deps.setPersistedProviderSelection({
      providerKind: state.providerKind,
      modelProvider: state.modelProvider,
      modelName: next.modelName
    });
  }

  // Updates the visible controls for each key in `apply`. It never dispatches
  // events, never marks the form dirty and never shows a toast.
  function applyToForm(apply, deps) {
    const applied = [];
    if (!apply || typeof apply !== 'object') return applied;
    const resolved = resolveDeps(deps);
    const providerChanges = {};
    let hasProviderChange = false;
    let syncLabels = false;
    Object.keys(apply).forEach((key) => {
      if (!isWritableKey(key)) return;
      if (isProviderKey(key)) {
        providerChanges[key] = apply[key];
        hasProviderChange = true;
        return;
      }
      if (!hasOwn(FIELD_REFRESHERS, key)) return;
      const enterprise = globalThis.FsbEnterpriseMode;
      if (enterprise?.current?.enabled && Object.hasOwn(enterprise.forced, key)) return;
      try {
        if (FIELD_REFRESHERS[key](effectiveValue(key, apply[key]), resolved) === true) syncLabels = true;
        applied.push(key);
      } catch (_error) {
        warnRefreshFailed();
      }
    });
    if (hasProviderChange) {
      try {
        refreshProviderGroup(providerChanges, resolved);
        Object.keys(providerChanges).forEach((key) => applied.push(key));
      } catch (_error) {
        warnRefreshFailed();
      }
    } else if (syncLabels) {
      resolved.syncSelectLabels();
    }
    return applied;
  }

  // The value lastKnown holds for a key, or NO_VALUE when its token cannot be
  // read back. A pending key missing from lastKnown was removed, and reads as
  // undefined, which refreshes to its default.
  const NO_VALUE = Object.freeze({});
  function lastKnownValue(key) {
    if (!lastKnown.has(key)) return undefined;
    const token = lastKnown.get(key);
    if (token === '#undefined') return undefined;
    if (token === '#unserializable') return NO_VALUE;
    try {
      return JSON.parse(token);
    } catch (_error) {
      return NO_VALUE;
    }
  }

  // Shows again every untouched key that changed outside the panel since the
  // last reset. The load path calls this once it has filled the form from its
  // own storage snapshot, so a write that landed while the load was awaiting
  // wins over that older snapshot instead of being hidden by it.
  function reconcile(deps) {
    const apply = {};
    if (!getSchema()) return [];
    pending.forEach((key) => {
      if (touched.has(key) || !isWritableKey(key) || !hasFieldRefresher(key)) return;
      const value = lastKnownValue(key);
      if (value !== NO_VALUE) apply[key] = value;
    });
    return Object.keys(apply).length > 0 ? applyToForm(apply, deps) : [];
  }

  function onStorageChanged(changes, area) {
    try {
      const result = noteStorageChanges(changes, area);
      if (result && Object.keys(result.apply).length > 0) applyToForm(result.apply);
    } catch (_error) {
      warnRefreshFailed();
    }
  }

  function onEdit(event) {
    const target = event && event.target;
    const id = target && typeof target.id === 'string' ? target.id : '';
    if (IMMEDIATE_WRITE_IDS.indexOf(id) !== -1) return;
    const key = keyForElementId(id);
    if (key) noteTouched(key);
  }

  function onClickEdit(event) {
    const target = event && event.target;
    const button = target && typeof target.closest === 'function' ? target.closest(CLICK_EDIT_SELECTOR) : null;
    if (button) onEdit({ target: button });
  }

  function attach() {
    if (attached) return false;
    attached = true;
    if (typeof chrome !== 'undefined' && chrome && chrome.storage && chrome.storage.onChanged
        && typeof chrome.storage.onChanged.addListener === 'function') {
      chrome.storage.onChanged.addListener(onStorageChanged);
    }
    if (typeof document !== 'undefined' && document && typeof document.addEventListener === 'function') {
      document.addEventListener('input', onEdit, true);
      document.addEventListener('change', onEdit, true);
      document.addEventListener('click', onClickEdit, true);
    }
    return true;
  }

  const api = {
    PROVIDER_GROUP_KEYS,
    keyForElementId,
    noteTouched,
    noteSelfWrite,
    dropSelfWrites,
    noteStorageChanges,
    filterForSave,
    willWriteProviderGroup,
    noteSaved,
    reset,
    applyToForm,
    reconcile,
    attach,
    inspect
  };

  global.FSBSettingsSync = Object.freeze(api);
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this));


// Export for potential use by other scripts
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    dashboardState,
    switchSection,
    addLog,
    showToast,
    loadSessionList,
    viewSession,
    deleteSession,
    FSBDiscoveryUI: globalThis.FSBDiscoveryUI,
    FSBSettingsSync: globalThis.FSBSettingsSync
  };
}
