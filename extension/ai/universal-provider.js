/**
 * What FSB knows of each provider by itself: which setting holds its API key,
 * and how an address typed for LM Studio is read. The endpoints, the request
 * formats and the calls are pi-ai's (offscreen/pi-host.js).
 */

const PROVIDER_CONFIGS = {
  xai: { keyField: 'apiKey' },
  openai: { keyField: 'openaiApiKey' },
  anthropic: { keyField: 'anthropicApiKey' },
  gemini: { keyField: 'geminiApiKey' },
  openrouter: { keyField: 'openrouterApiKey' },
  fsb: { keyField: 'fsbTrialId' },        // the free trial: a random trial ID, no key (utils/fsb-trial.js)
  custom: { keyField: 'customApiKey' },   // any OpenAI-compatible address
  lmstudio: { keyField: null }            // a local server, no key
};

/**
 * Normalize a provider base URL by stripping path suffixes and ensuring http:// prefix.
 * @param {string} provider - Provider key (e.g. 'lmstudio')
 * @param {string} baseUrl - Raw base URL from settings
 * @returns {string} Normalized base URL
 */
function normalizeProviderBaseUrl(provider, baseUrl) {
  const defaultUrl = provider === 'lmstudio' ? 'http://localhost:1234' : '';
  if (!baseUrl) return defaultUrl;

  let url = baseUrl.trim();
  // Strip known path suffixes
  url = url.replace(/\/v1\/chat\/completions\/?$/, '');
  url = url.replace(/\/v1\/?$/, '');
  // Remove trailing slashes
  url = url.replace(/\/+$/, '');
  // Prepend http:// if no protocol
  if (!/^https?:\/\//i.test(url)) {
    url = 'http://' + url;
  }
  return url;
}

// Export for use in other modules
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { PROVIDER_CONFIGS, normalizeProviderBaseUrl };
}
