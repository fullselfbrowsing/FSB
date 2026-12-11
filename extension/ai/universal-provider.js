/**
 * Universal AI Provider for FSB
 * A model-agnostic provider that works with any OpenAI-compatible API
 */

// Provider configurations for known services
const PROVIDER_CONFIGS = {
  xai: {
    endpoint: 'https://api.x.ai/v1/chat/completions',
    authHeader: 'Authorization',
    authPrefix: 'Bearer',
    keyField: 'apiKey'
  },
  openai: {
    endpoint: 'https://api.openai.com/v1/chat/completions',
    authHeader: 'Authorization',
    authPrefix: 'Bearer',
    keyField: 'openaiApiKey'
  },
  anthropic: {
    endpoint: 'https://api.anthropic.com/v1/messages',
    authHeader: 'x-api-key',
    authPrefix: '',
    keyField: 'anthropicApiKey',
    customFormat: true // Uses different message format
  },
  gemini: {
    endpoint: 'https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent',
    authQuery: 'key', // API key in query string
    keyField: 'geminiApiKey',
    customFormat: true // Uses different request format
  },
  custom: {
    // For custom OpenAI-compatible endpoints
    endpoint: '{customEndpoint}',
    authHeader: 'Authorization',
    authPrefix: 'Bearer',
    keyField: 'customApiKey'
  },
  lmstudio: {
    // Local LM Studio server - no API key required
    endpoint: '{lmstudioBaseUrl}/v1/chat/completions',
    keyField: null,
    noAuth: true
  },
  openrouter: {
    endpoint: 'https://openrouter.ai/api/v1/chat/completions',
    authHeader: 'Authorization',
    authPrefix: 'Bearer',
    keyField: 'openrouterApiKey'
  }
};

// Cache for successful parameter configurations per model
// PERF: Size-limited to prevent unbounded growth
const parameterCache = new Map();
const PARAM_CACHE_MAX = 50;

// Rate limit tracking per provider
// PERF: Entries expire after 10 minutes
const rateLimitState = new Map();
const RATE_LIMIT_MAX = 50;
const RATE_LIMIT_TTL = 10 * 60 * 1000; // 10 minutes
const RETRYABLE_REQUEST_PARAMETERS = Object.freeze([
  'temperature', 'top_p', 'frequency_penalty', 'presence_penalty'
]);

/**
 * PERF: Set a value in a size-limited Map, evicting oldest if over limit.
 */
function boundedMapSet(map, key, value, maxSize) {
  map.set(key, value);
  if (map.size > maxSize) {
    const firstKey = map.keys().next().value;
    map.delete(firstKey);
  }
}

// Default request timeout in milliseconds
// Increased from 20s: later iterations with longer history can take 15-25s
// Adaptive timeout scales with prompt size to handle multi-turn conversations
const DEFAULT_REQUEST_TIMEOUT = 30000;

// Maximum timeout cap - never wait longer than this
// Increased from 35s: API calls to large-context models can take 40-50s on first attempt
const MAX_REQUEST_TIMEOUT = 60000;

// Higher base timeout for reasoning models (internal chain-of-thought takes longer)
const REASONING_MODEL_TIMEOUT = 45000;

// Higher cap for reasoning models
const MAX_REASONING_TIMEOUT = 90000;

// Private classification keeps timeout and caller cancellation distinct without
// exposing the caller's AbortSignal reason or changing the legacy timeout error.
const providerTimeoutErrors = new WeakSet();
const fetchConsumptionResults = new WeakMap();

function createProviderAbortError() {
  const error = new Error('Provider request aborted');
  error.name = 'AbortError';
  error.code = 'FSB_PROVIDER_ABORTED';
  return error;
}

function createProviderTimeoutError(timeout) {
  const error = new Error(`API request timed out after ${timeout}ms`);
  providerTimeoutErrors.add(error);
  return error;
}

function createInvalidProviderSignalError() {
  const error = new TypeError('options.signal must be AbortSignal-shaped');
  error.code = 'FSB_PROVIDER_SIGNAL_INVALID';
  return error;
}

function isAbortSignalShaped(signal) {
  try {
    return !!signal && typeof signal === 'object' && typeof signal.aborted === 'boolean' &&
      typeof signal.addEventListener === 'function' &&
      typeof signal.removeEventListener === 'function';
  } catch {
    return false;
  }
}

function readCallerSignal(options) {
  let signal;
  try {
    signal = options && options.signal;
  } catch {
    throw createInvalidProviderSignalError();
  }
  if (signal === undefined) return null;
  if (!isAbortSignalShaped(signal)) throw createInvalidProviderSignalError();
  return signal;
}

function callerIsAborted(signal) {
  if (!signal) return false;
  try {
    return signal.aborted === true;
  } catch {
    return true;
  }
}

function throwIfCallerAborted(signal) {
  if (callerIsAborted(signal)) throw createProviderAbortError();
}

function waitWithCallerSignal(waitTime, callerSignal) {
  throwIfCallerAborted(callerSignal);
  return new Promise((resolve, reject) => {
    let settled = false;
    let timerId = null;

    const cleanup = () => {
      if (timerId !== null) clearTimeout(timerId);
      if (callerSignal) callerSignal.removeEventListener('abort', onAbort);
    };
    const settle = (operation) => {
      if (settled) return;
      settled = true;
      cleanup();
      operation();
    };
    const onAbort = () => {
      settle(() => reject(createProviderAbortError()));
    };

    if (callerSignal) {
      callerSignal.addEventListener('abort', onAbort, { once: true });
      if (callerIsAborted(callerSignal)) {
        onAbort();
        return;
      }
    }
    timerId = setTimeout(() => {
      settle(() => {
        try {
          throwIfCallerAborted(callerSignal);
          resolve();
        } catch (error) {
          reject(error);
        }
      });
    }, waitTime);
  });
}

// Local inference can spend minutes loading and evaluating a large prompt.
// LM Studio stays separately bounded so hosted-provider latency behavior does
// not change.
const LMSTUDIO_REQUEST_TIMEOUT = 180000;
const LMSTUDIO_MAX_TIMEOUT = 300000;
const LMSTUDIO_TIMEOUT_PER_5K_TOKENS = 30000;

/**
 * Calculate adaptive timeout based on prompt/request size, model type, and retry attempt.
 * Hosted providers use their existing 30s/45s bases. LM Studio uses a 180s
 * base plus 30s per complete 5K estimated input tokens, capped at 300s.
 * Progressive increase on retries: attempt 0 = base, attempt 1 = base * 1.5, attempt 2 = base * 2
 * @param {Object} requestBody - The request body to estimate size from
 * @param {string} modelName - The model name to check for reasoning model patterns
 * @param {number} attempt - Retry attempt number (0-based), increases timeout progressively
 * @param {string} providerKey - Optional provider key for provider-specific budgets
 * @returns {number} Timeout in milliseconds
 */
function estimateRequestTextCharacters(value, key = '', seen = new WeakSet()) {
  if (value == null) return 0;
  if (typeof value === 'string') {
    if (/^data:image\/[a-z0-9.+-]+;base64,/i.test(value)) return 0;
    if (key === 'data' && value.length > 256 && /^[A-Za-z0-9+/]+=*$/.test(value)) return 0;
    return value.length;
  }
  if (typeof value !== 'object') return String(value).length;
  if (seen.has(value)) return 0;
  seen.add(value);
  if (Array.isArray(value)) {
    return value.reduce((sum, item) => sum + estimateRequestTextCharacters(item, '', seen), 0);
  }
  const imageMime = typeof value.mimeType === 'string'
    ? value.mimeType
    : (typeof value.media_type === 'string' ? value.media_type : '');
  let chars = 0;
  for (const [childKey, child] of Object.entries(value)) {
    // Image bytes are network payload, not prompt text. Metadata (mime type,
    // labels, dimensions) remains countable through the surrounding fields.
    if (childKey === 'data' && typeof child === 'string'
        && (/^image\//i.test(imageMime)
          || (child.length > 256 && /^[A-Za-z0-9+/]+=*$/.test(child)))) continue;
    chars += estimateRequestTextCharacters(child, childKey, seen);
  }
  return chars;
}

function requestContainsImageData(value, key = '', parent = null, seen = new WeakSet()) {
  if (value == null) return false;
  if (typeof value === 'string') {
    if (/^data:image\/[a-z0-9.+-]+;base64,/i.test(value)) return true;
    const parentMime = parent && typeof parent === 'object'
      ? (parent.mimeType || parent.media_type || '')
      : '';
    return key === 'data' && /^image\//i.test(String(parentMime));
  }
  if (typeof value !== 'object' || seen.has(value)) return false;
  seen.add(value);
  if (value.type === 'image' || value.inlineData || value.inline_data) return true;
  return Object.entries(value).some(([childKey, child]) => (
    requestContainsImageData(child, childKey, value, seen)
  ));
}

/**
 * Normalize an outbound chat-completions request for provider-specific API
 * compatibility without mutating the caller's request object.
 *
 * OpenAI's current Chat Completions API uses max_completion_tokens. GPT-5 and
 * o-series reasoning models also reject sampling parameters unless they are
 * running in a compatible non-reasoning mode, which FSB does not force.
 * Other providers keep their existing OpenAI-compatible request shape.
 *
 * @param {string} providerKey - Provider key such as openai, xai, or openrouter
 * @param {string} modelName - Exact provider model ID
 * @param {Object} requestBody - Provider-formatted request body
 * @returns {Object} The normalized request body
 */
function normalizeProviderChatRequest(providerKey, modelName, requestBody) {
  if (providerKey !== 'openai' || !requestBody || typeof requestBody !== 'object' || Array.isArray(requestBody)) {
    return requestBody;
  }

  const normalized = { ...requestBody };
  const hasModernLimit = Object.prototype.hasOwnProperty.call(normalized, 'max_completion_tokens');
  if (!hasModernLimit && Object.prototype.hasOwnProperty.call(normalized, 'max_tokens')) {
    normalized.max_completion_tokens = normalized.max_tokens;
  }
  delete normalized.max_tokens;

  const model = String(modelName || '').trim().toLowerCase();
  const isReasoningFamily = /^gpt-5(?:$|[.-])/.test(model) || /^o\d+(?:$|[.-])/.test(model);
  if (isReasoningFamily) {
    delete normalized.temperature;
    delete normalized.top_p;
    delete normalized.logprobs;
    delete normalized.top_logprobs;
  }

  return normalized;
}

function calculateAdaptiveTimeout(requestBody, modelName = '', attempt = 0, providerKey = '') {
  const isLmStudio = providerKey === 'lmstudio';
  const isReasoning = /reasoning|grok-4(?!.*(?:fast|mini))/.test(modelName);
  const baseTimeout = isLmStudio
    ? LMSTUDIO_REQUEST_TIMEOUT
    : (isReasoning ? REASONING_MODEL_TIMEOUT : DEFAULT_REQUEST_TIMEOUT);
  const maxTimeout = isLmStudio
    ? LMSTUDIO_MAX_TIMEOUT
    : (isReasoning ? MAX_REASONING_TIMEOUT : MAX_REQUEST_TIMEOUT);

  // Progressive multiplier: 1x, 1.5x, 2x for attempts 0, 1, 2+
  const retryMultiplier = 1 + (Math.min(attempt, 2) * 0.5);

  try {
    const estimatedChars = estimateRequestTextCharacters(requestBody);
    const estimatedTokens = estimatedChars / 4;
    const extra = Math.floor(estimatedTokens / 5000)
      * (isLmStudio ? LMSTUDIO_TIMEOUT_PER_5K_TOKENS : 5000);
    return Math.min(Math.round((baseTimeout + extra) * retryMultiplier), maxTimeout);
  } catch {
    return Math.min(Math.round(baseTimeout * retryMultiplier), maxTimeout);
  }
}

// Maximum retry attempts for rate-limited requests
const MAX_RATE_LIMIT_RETRIES = 3;

/**
 * Universal AI Provider that adapts to any model
 */
class UniversalProvider {
  constructor(settings) {
    if (globalThis.FsbPlatform?.caps?.builtInAI === false) throw globalThis.FsbPlatform.unavailable('built-in AI');
    this.settings = settings;
    this.model = settings.modelName;
    this.provider = settings.modelProvider || 'xai';
    this.config = PROVIDER_CONFIGS[this.provider] || PROVIDER_CONFIGS.custom;
    
    // Initialize parameter cache for this model if not exists
    const cacheKey = `${this.provider}:${this.model}`;
    if (!parameterCache.has(cacheKey)) {
      boundedMapSet(parameterCache, cacheKey, null, PARAM_CACHE_MAX);
    }
  }
  
  /**
   * Build request with automatic parameter discovery
   */
  async buildRequest(prompt, options = {}) {
    const cacheKey = `${this.provider}:${this.model}`;
    const cachedParams = parameterCache.get(cacheKey);

    // Start with minimal base request
    // Support pre-built messages array for multi-turn conversations
    // Falls back to systemPrompt/userPrompt for backward compatibility
    let request = {
      model: this.model,
      messages: prompt.messages || [
        {
          role: "system",
          content: prompt.systemPrompt
        },
        {
          role: "user",
          content: prompt.userPrompt
        }
      ],
      max_tokens: 2000
    };
    
    // If we have cached successful parameters, use them
    if (cachedParams) {
      request = { ...request, ...cachedParams };
      return this.formatForProvider(request);
    }
    
    // Otherwise, try with common parameters if not in retry mode
    if (!options.retry) {
      request = {
        ...request,
        temperature: 0.7,
        top_p: 0.9
        // Don't add frequency_penalty or presence_penalty by default
      };
      
    }
    
    return this.formatForProvider(request);
  }
  
  /**
   * Format request for specific providers
   */
  formatForProvider(request) {
    switch (this.provider) {
      case 'gemini':
        return this.formatGeminiRequest(request);
      case 'anthropic':
        return this.formatAnthropicRequest(request);
      default:
        return request; // OpenAI-compatible format
    }
  }
  
  /**
   * Convert to Gemini format
   * Handles both single-shot and multi-turn conversation formats
   */
  formatGeminiRequest(request) {
    // Check if this is a multi-turn conversation (more than 2 messages)
    const messages = request.messages;
    let contents;

    if (messages.length <= 2) {
      // Legacy single-shot format: combine system + user
      contents = [{
        role: "user",
        parts: [{
          text: messages[0].content + "\\n\\n" + messages[1].content
        }]
      }];
    } else {
      // Multi-turn format: convert to Gemini's expected format
      // Gemini uses "user" and "model" roles (not "assistant")
      contents = [];
      let systemPrompt = '';

      for (const msg of messages) {
        if (msg.role === 'system') {
          // Prepend system prompt to first user message
          systemPrompt = msg.content + "\\n\\n";
        } else if (msg.role === 'user') {
          contents.push({
            role: 'user',
            parts: [{ text: systemPrompt + msg.content }]
          });
          systemPrompt = ''; // Only prepend to first user message
        } else if (msg.role === 'assistant') {
          contents.push({
            role: 'model',
            parts: [{ text: msg.content }]
          });
        }
      }
    }

    return {
      contents,
      generationConfig: {
        temperature: request.temperature || 0.7,
        topP: request.top_p || 0.9,
        maxOutputTokens: request.max_tokens || 2000
      },
      safetySettings: [
        {
          category: "HARM_CATEGORY_HARASSMENT",
          threshold: "BLOCK_NONE"
        },
        {
          category: "HARM_CATEGORY_HATE_SPEECH",
          threshold: "BLOCK_NONE"
        },
        {
          category: "HARM_CATEGORY_SEXUALLY_EXPLICIT",
          threshold: "BLOCK_NONE"
        },
        {
          category: "HARM_CATEGORY_DANGEROUS_CONTENT",
          threshold: "BLOCK_NONE"
        }
      ]
    };
  }

  /**
   * Convert to Anthropic format
   * Handles both single-shot and multi-turn conversation formats
   */
  formatAnthropicRequest(request) {
    const messages = request.messages;

    // Extract system prompt (first message with role 'system')
    const systemMsg = messages.find(m => m.role === 'system');
    const systemPrompt = systemMsg ? systemMsg.content : '';

    // Filter out system messages for the messages array
    const conversationMessages = messages.filter(m => m.role !== 'system');

    return {
      model: request.model,
      messages: conversationMessages,
      system: systemPrompt,
      max_tokens: request.max_tokens || 2000,
      temperature: request.temperature || 0.7
    };
  }
  
  /**
   * Get API endpoint
   */
  getEndpoint() {
    let endpoint = this.config.endpoint;

    // Replace placeholders
    endpoint = endpoint.replace('{model}', this.model);
    endpoint = endpoint.replace('{customEndpoint}', this.settings.customEndpoint || '');
    endpoint = endpoint.replace('{lmstudioBaseUrl}',
      normalizeProviderBaseUrl('lmstudio', this.settings.lmstudioBaseUrl));

    // Add API key to query string if needed
    if (this.config.authQuery) {
      const separator = endpoint.includes('?') ? '&' : '?';
      endpoint += `${separator}${this.config.authQuery}=${this.settings[this.config.keyField]}`;
    }

    return endpoint;
  }
  
  /**
   * Get request headers
   */
  getHeaders() {
    const headers = {
      'Content-Type': 'application/json'
    };

    // Skip auth for local providers (e.g. LM Studio)
    if (this.config.noAuth) {
      return headers;
    }

    // Add auth header if not using query string auth
    if (this.config.authHeader && !this.config.authQuery) {
      const apiKey = this.settings[this.config.keyField];
      const authValue = this.config.authPrefix
        ? `${this.config.authPrefix} ${apiKey}`
        : apiKey;
      headers[this.config.authHeader] = authValue;
    }

    return headers;
  }
  
  /**
   * Create a fetch request with timeout
   * @param {string} endpoint - The API endpoint
   * @param {Object} fetchOptions - Fetch options
   * @param {number} timeout - Timeout in milliseconds
   * @param {AbortSignal|null} callerSignal - Optional caller-owned cancellation signal
   * @returns {Promise<Response>}
   */
  async fetchWithTimeout(
    endpoint,
    fetchOptions,
    timeout = DEFAULT_REQUEST_TIMEOUT,
    callerSignal = null,
    consumeResponse = null
  ) {
    if (callerSignal !== null && !isAbortSignalShaped(callerSignal)) {
      throw createInvalidProviderSignalError();
    }
    throwIfCallerAborted(callerSignal);

    const controller = new AbortController();
    let abortCause = null;
    let rejectCancellation;
    const cancellation = new Promise((_resolve, reject) => {
      rejectCancellation = reject;
    });
    const abortOwnedOperation = (cause) => {
      if (abortCause !== null) return;
      abortCause = cause;
      controller.abort();
      rejectCancellation(cause === 'caller'
        ? createProviderAbortError()
        : createProviderTimeoutError(timeout));
    };
    const onCallerAbort = () => {
      abortOwnedOperation('caller');
    };

    if (callerSignal) {
      callerSignal.addEventListener('abort', onCallerAbort, { once: true });
      if (callerIsAborted(callerSignal)) onCallerAbort();
    }

    const timeoutId = setTimeout(() => {
      abortOwnedOperation('timeout');
    }, timeout);

    try {
      const response = await Promise.race([
        fetch(endpoint, {
          ...fetchOptions,
          signal: controller.signal
        }),
        cancellation
      ]);
      if (abortCause === 'caller') throw createProviderAbortError();
      if (abortCause === 'timeout') throw createProviderTimeoutError(timeout);
      if (typeof consumeResponse === 'function') {
        const body = await Promise.race([
          Promise.resolve().then(() => consumeResponse(response)),
          cancellation
        ]);
        if (abortCause === 'caller') throw createProviderAbortError();
        if (abortCause === 'timeout') throw createProviderTimeoutError(timeout);
        const completed = Object.freeze({});
        fetchConsumptionResults.set(completed, { response, body });
        return completed;
      }
      return response;
    } catch (error) {
      if (error && error.code === 'FSB_PROVIDER_ABORTED') throw error;
      if (providerTimeoutErrors.has(error)) throw error;
      if (abortCause === 'caller') throw createProviderAbortError();
      if (abortCause === 'timeout' || (error && error.name === 'AbortError')) {
        throw createProviderTimeoutError(timeout);
      }
      throw error;
    } finally {
      clearTimeout(timeoutId);
      if (callerSignal) callerSignal.removeEventListener('abort', onCallerAbort);
    }
  }

  /**
   * Handle rate-limited responses with exponential backoff
   * @param {Response} response - The HTTP response
   * @param {number} attemptNumber - Current attempt number
   * @returns {Promise<{shouldRetry: boolean, waitTime: number}>}
   */
  async handleRateLimit(response, attemptNumber = 1) {
    const providerKey = this.provider;

    // Get current rate limit state
    let state = rateLimitState.get(providerKey) || { backoff: 1000, lastError: 0 };

    // Parse Retry-After header if present
    const retryAfter = response.headers.get('Retry-After');
    let waitTime;

    if (retryAfter) {
      // Retry-After can be seconds (number) or HTTP date
      if (/^\d+$/.test(retryAfter)) {
        waitTime = parseInt(retryAfter) * 1000;
      } else {
        const retryDate = new Date(retryAfter);
        waitTime = Math.max(0, retryDate.getTime() - Date.now());
      }
    } else {
      // Exponential backoff: 1s, 2s, 4s, 8s, etc.
      waitTime = Math.min(state.backoff * Math.pow(2, attemptNumber - 1), 60000);
    }

    // Update rate limit state
    state.backoff = waitTime;
    state.lastError = Date.now();
    boundedMapSet(rateLimitState, providerKey, state, RATE_LIMIT_MAX);

    console.log(`[FSB API] Rate limited by ${this.provider}. Waiting ${waitTime}ms before retry (attempt ${attemptNumber}/${MAX_RATE_LIMIT_RETRIES})`);

    return {
      shouldRetry: attemptNumber < MAX_RATE_LIMIT_RETRIES,
      waitTime
    };
  }

  /**
   * Send request with automatic retry on parameter errors
   * Enhanced with timeout and rate-limit handling
   */
  async sendRequest(requestBody, options = {}) {
    const callerSignal = readCallerSignal(options);
    throwIfCallerAborted(callerSignal);
    requestBody = normalizeProviderChatRequest(this.provider, this.model, requestBody);
    // The secret values FSB filled into a tab (vault/secret-registry.js) are
    // left out of the conversation that reaches the model, every live value
    // counting; tool schemas, roles and ids stay as they are.
    const secretRegistry = typeof globalThis !== 'undefined' ? globalThis.fsbSecretRegistry : null;
    if (secretRegistry && typeof secretRegistry.scrubRequest === 'function') requestBody = secretRegistry.scrubRequest(requestBody);

    // Use adaptive timeout based on request size and retry attempt if no explicit timeout provided
    const attempt = options.attempt || 0;
    const defaultTimeout = options.timeout || calculateAdaptiveTimeout(requestBody, this.model, attempt, this.provider);
    const { retry = false, rateLimitAttempt = 0, timeout = defaultTimeout } = options;

    try {
      throwIfCallerAborted(callerSignal);
      let fetched = await this.fetchWithTimeout(
        this.getEndpoint(),
        {
          method: 'POST',
          headers: this.getHeaders(),
          body: JSON.stringify(requestBody)
        },
        timeout,
        callerSignal,
        async (response) => {
          if (response.status === 429 || response.status === 503) {
            return {
              kind: 'text',
              value: await response.text().catch(() => 'Rate limit exceeded')
            };
          }
          if (!response.ok) {
            return { kind: 'text', value: await response.text() };
          }
          return { kind: 'json', value: await response.json() };
        }
      );
      const consumed = fetchConsumptionResults.get(fetched) || null;
      const response = consumed ? consumed.response : fetched;
      const consumedBody = consumed ? consumed.body : null;
      fetched = null;
      throwIfCallerAborted(callerSignal);

      // Handle rate limiting (429) and service unavailable (503)
      if (response.status === 429 || response.status === 503) {
        const { shouldRetry, waitTime } = await this.handleRateLimit(response, rateLimitAttempt + 1);
        throwIfCallerAborted(callerSignal);

        if (shouldRetry) {
          // Wait and retry
          await waitWithCallerSignal(waitTime, callerSignal);
          throwIfCallerAborted(callerSignal);
          return this.sendRequest(requestBody, {
            ...options,
            signal: callerSignal || undefined,
            rateLimitAttempt: rateLimitAttempt + 1
          });
        } else {
          const errorText = consumedBody && consumedBody.kind === 'text'
            ? consumedBody.value
            : await response.text().catch(() => 'Rate limit exceeded');
          throwIfCallerAborted(callerSignal);
          const error = new Error(`${this.provider} API rate limit exceeded after ${MAX_RATE_LIMIT_RETRIES} retries: ${errorText}`);
          error.isRateLimited = true;
          throw error;
        }
      }

      if (!response.ok) {
        const errorText = consumedBody && consumedBody.kind === 'text'
          ? consumedBody.value
          : await response.text();
        throwIfCallerAborted(callerSignal);
        const error = new Error(`${this.provider} API error: ${response.status} - ${errorText}`);
        error.status = response.status;
        error.responseText = errorText;
        throw error;
      }

      const result = consumedBody && consumedBody.kind === 'json'
        ? consumedBody.value
        : await response.json();
      throwIfCallerAborted(callerSignal);

      // Reset rate limit backoff on success
      rateLimitState.delete(this.provider);

      // Cache successful parameters
      if (!retry && requestBody.temperature !== undefined) {
        const cacheKey = `${this.provider}:${this.model}`;
        const paramsToCache = {
          temperature: requestBody.temperature,
          top_p: requestBody.top_p
        };
        boundedMapSet(parameterCache, cacheKey, paramsToCache, PARAM_CACHE_MAX);
      }

      return result;

    } catch (error) {
      if (error && error.code === 'FSB_PROVIDER_ABORTED') throw error;
      if (!providerTimeoutErrors.has(error)) throwIfCallerAborted(callerSignal);

      // Check if error is due to unsupported parameters
      if (error.status === 400 && error.responseText && !requestContainsImageData(requestBody)) {
        const unsupportedParam = this.extractUnsupportedParameter(error.responseText);
        if (unsupportedParam && !retry) {
          throwIfCallerAborted(callerSignal);
          console.log('[FSB API] Retrying without an unsupported optional request parameter');

          // Rebuild request without the problematic parameter
          const cleanedRequest = this.removeParameter(requestBody, unsupportedParam);

          // Retry with cleaned request
          throwIfCallerAborted(callerSignal);
          return this.sendRequest(cleanedRequest, {
            ...options,
            signal: callerSignal || undefined,
            retry: true
          });
        }
      }

      throw error;
    }
  }
  
  /**
   * Extract unsupported parameter from error message
   */
  extractUnsupportedParameter(errorText) {
    // Common patterns for parameter errors
    const patterns = [
      /not supported.*?:\s*(\w+)/i,
      /invalid.*?argument.*?:\s*(\w+)/i,
      /unknown.*?parameter.*?:\s*(\w+)/i,
      /(\w+).*?not.*?supported/i,
      /argument.*?(\w+).*?invalid/i
    ];
    
    for (const pattern of patterns) {
      const match = errorText.match(pattern);
      if (match) {
        // Convert camelCase to snake_case if needed
        const param = match[1];
        const snakeCase = param.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`);
        return RETRYABLE_REQUEST_PARAMETERS.includes(snakeCase) ? snakeCase : null;
      }
    }
    
    return null;
  }
  
  /**
   * Remove parameter from request
   */
  removeParameter(request, param) {
    const cleaned = { ...request };
    
    // Remove both snake_case and camelCase versions
    delete cleaned[param];
    delete cleaned[param.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase())];
    
    // For Gemini format
    if (cleaned.generationConfig) {
      delete cleaned.generationConfig[param];
      const camelCase = param.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
      delete cleaned.generationConfig[camelCase];
    }
    
    return cleaned;
  }
  
  /**
   * Parse response from any provider
   */
  parseResponse(response) {
    let content, usage;
    
    switch (this.provider) {
      case 'gemini':
        if (!response.candidates || response.candidates.length === 0) {
          throw new Error('No response from Gemini API');
        }
        content = response.candidates[0].content.parts[0].text;
        
        // Debug: Log raw Gemini response before cleaning (only in debug mode)
        
        usage = {
          inputTokens: response.usageMetadata?.promptTokenCount || 0,
          outputTokens: response.usageMetadata?.candidatesTokenCount || 0,
          totalTokens: response.usageMetadata?.totalTokenCount || 0
        };
        break;
        
      case 'anthropic':
        content = response.content[0].text;
        usage = {
          inputTokens: response.usage?.input_tokens || 0,
          outputTokens: response.usage?.output_tokens || 0,
          totalTokens: (response.usage?.input_tokens || 0) + (response.usage?.output_tokens || 0)
        };
        break;
        
      default:
        // OpenAI-compatible format (including xAI)
        if (!response.choices || response.choices.length === 0) {
          throw new Error(`No response from ${this.provider} API`);
        }
        content = response.choices[0].message.content;
        
        // Debug: raw xAI response logging removed for performance
        
        // Handle xAI's separate reasoning token counting
        if (this.provider === 'xai' && response.usage?.completion_tokens_details?.reasoning_tokens) {
          const reasoningTokens = response.usage.completion_tokens_details.reasoning_tokens;
          const completionTokens = response.usage.completion_tokens || 0;
          
          usage = {
            inputTokens: response.usage?.prompt_tokens || 0,
            outputTokens: completionTokens,
            reasoningTokens: reasoningTokens,
            totalTokens: (response.usage?.prompt_tokens || 0) + completionTokens + reasoningTokens
          };
        } else {
          usage = {
            inputTokens: response.usage?.prompt_tokens || 0,
            outputTokens: response.usage?.completion_tokens || 0,
            totalTokens: response.usage?.total_tokens || 0
          };
        }
    }
    
    // Return raw text as-is -- FSB uses CLI format (not JSON) since v10.0.
    // Do NOT call cleanResponse/parseJSONSafely: those functions strip text
    // before the first '{', mangle CLI commands with JSON fixers, and can
    // destroy the entire response. The downstream CLI parser (parseCliResponse
    // in ai-integration.js) handles all interpretation.
    return {
      content: content,
      usage,
      model: response.model || this.model
    };
  }
  
  // -----------------------------------------------------------------------
  // cleanResponse / parseJSONSafely / fixTruncatedJSON / fixCommonMalformations /
  // fixJSONStructure / ensureQuotedPropertyNames / fixMissingCommas /
  // extractJSONFallback -- DELETED 2026-04-19 (Phase 183).
  //
  // These methods mangled CLI-format AI responses by stripping text before
  // the first '{' and running JSON fixers on non-JSON content. This destroyed
  // the entire response before it reached parseCliResponse. The regression
  // was introduced in v0.9.24 and fixed across commits 8a7a8cf, 1ff5b52,
  // 7ba62d9 by bypassing these methods in parseResponse(). Deleted entirely
  // to prevent future accidental re-enablement.
  //
  // See: Phase 180 audit findings AC-02, AC-11.
  // -----------------------------------------------------------------------
  
  
  /**
   * Test connection
   */
  async testConnection() {
    const testPrompt = {
      systemPrompt: "You are a helpful assistant. Respond with only valid JSON.",
      userPrompt: "Test connection. Respond with exactly: {\"status\": \"ok\"}"
    };

    const startTime = Date.now();

    try {
      const request = await this.buildRequest(testPrompt);
      const response = await this.sendRequest(request);
      const parsed = this.parseResponse(response);
      const responseTime = Date.now() - startTime;

      return {
        ok: true,
        success: true,  // Keep for backward compatibility
        message: parsed.content,
        model: parsed.model || this.model,
        responseTime,
        data: parsed.content
      };
    } catch (error) {
      const responseTime = Date.now() - startTime;

      return {
        ok: false,
        success: false,  // Keep for backward compatibility
        error: error.message,
        message: error.message,
        model: this.model,
        responseTime
      };
    }
  }
}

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

/**
 * Build the /v1/models discovery endpoint for a provider.
 * @param {string} provider - Provider key
 * @param {string} baseUrl - Raw base URL from settings
 * @returns {string} Full models endpoint URL
 */
function buildProviderModelsEndpoint(provider, baseUrl) {
  return normalizeProviderBaseUrl(provider, baseUrl) + '/v1/models';
}

/**
 * Parse an OpenAI-compatible model list response into unique model IDs.
 * @param {Object} response - Response object with data array of {id: string}
 * @returns {string[]} Deduplicated array of model IDs
 */
function parseOpenAICompatibleModelList(response) {
  if (!response || !Array.isArray(response.data)) return [];
  const seen = new Set();
  const ids = [];
  for (const entry of response.data) {
    if (entry && entry.id && !seen.has(entry.id)) {
      seen.add(entry.id);
      ids.push(entry.id);
    }
  }
  return ids;
}

// Export for use in other modules
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    UniversalProvider,
    PROVIDER_CONFIGS,
    calculateAdaptiveTimeout,
    estimateRequestTextCharacters,
    requestContainsImageData,
    normalizeProviderChatRequest,
    normalizeProviderBaseUrl,
    buildProviderModelsEndpoint,
    parseOpenAICompatibleModelList
  };
}
