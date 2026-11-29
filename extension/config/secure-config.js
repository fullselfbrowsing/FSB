// Secure configuration management for Chrome Extension
// This file handles encrypted API keys and sensitive data

class SecureConfig {
  constructor() {
    // Configuration keys that should be encrypted
    this.sensitiveKeys = [
      'apiKey',
      'openaiApiKey',
      'geminiApiKey',
      'anthropicApiKey',
      'customApiKey',
      'captchaApiKey'
    ];

    // Runtime decrypted values (never persisted)
    this.decryptedValues = new Map();

    // PERF: Singleton TextEncoder/TextDecoder to avoid per-call instantiation
    this._encoder = new TextEncoder();
    this._decoder = new TextDecoder();

  }
  
  // Initialize with master password (stored in memory only)
  async initialize(masterPassword) {
    this.masterPassword = masterPassword;
    
    // Load and decrypt all sensitive values
    const stored = await chrome.storage.local.get();
    
    for (const [key, value] of Object.entries(stored)) {
      if (this.sensitiveKeys.includes(key) && this.isEncrypted(value)) {
        try {
          const decrypted = await this.decrypt(value, masterPassword);
          this.decryptedValues.set(key, decrypted);
        } catch (error) {
          console.error('Failed to decrypt config key:', error.message);
        }
      }
    }
  }
  
  // Check if a value is encrypted
  isEncrypted(value) {
    try {
      const parsed = JSON.parse(value);
      return parsed.encrypted && parsed.salt && parsed.iv;
    } catch {
      return false;
    }
  }
  
  // Get decrypted value
  async getSecureValue(key) {
    // First check runtime cache
    if (this.decryptedValues.has(key)) {
      return this.decryptedValues.get(key);
    }
    
    // Try to load and decrypt
    const stored = await chrome.storage.local.get(key);
    const value = stored[key];
    
    if (!value) return null;
    
    if (this.isEncrypted(value) && this.masterPassword) {
      const decrypted = await this.decrypt(value, this.masterPassword);
      this.decryptedValues.set(key, decrypted);
      return decrypted;
    }
    
    // Return as-is if not encrypted
    return value;
  }
  
  // Encrypt a value
  async encrypt(text, password) {
    const data = this._encoder.encode(text);

    // Generate salt and derive key
    const salt = crypto.getRandomValues(new Uint8Array(64));
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      this._encoder.encode(password),
      'PBKDF2',
      false,
      ['deriveKey']
    );
    
    const key = await crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: salt,
        iterations: 10000,
        hash: 'SHA-256'
      },
      keyMaterial,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt']
    );
    
    // Encrypt
    const iv = crypto.getRandomValues(new Uint8Array(16));
    const encrypted = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: iv },
      key,
      data
    );
    
    return JSON.stringify({
      encrypted: btoa(String.fromCharCode(...new Uint8Array(encrypted))),
      salt: btoa(String.fromCharCode(...salt)),
      iv: btoa(String.fromCharCode(...iv))
    });
  }
  
  // Decrypt a value
  async decrypt(encryptedData, password) {
    const parsed = JSON.parse(encryptedData);

    // Decode base64
    const encrypted = Uint8Array.from(atob(parsed.encrypted), c => c.charCodeAt(0));
    const salt = Uint8Array.from(atob(parsed.salt), c => c.charCodeAt(0));
    const iv = Uint8Array.from(atob(parsed.iv), c => c.charCodeAt(0));

    // Derive key
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      this._encoder.encode(password),
      'PBKDF2',
      false,
      ['deriveKey']
    );
    
    const key = await crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: salt,
        iterations: 10000,
        hash: 'SHA-256'
      },
      keyMaterial,
      { name: 'AES-GCM', length: 256 },
      false,
      ['decrypt']
    );
    
    // Decrypt
    const decrypted = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv },
      key,
      encrypted
    );
    
    return this._decoder.decode(decrypted);
  }
  
  // Save encrypted configuration
  async saveSecure(key, value, password) {
    if (this.sensitiveKeys.includes(key)) {
      const encrypted = await this.encrypt(value, password || this.masterPassword);
      await chrome.storage.local.set({ [key]: encrypted });
      this.decryptedValues.set(key, value);
    } else {
      await chrome.storage.local.set({ [key]: value });
    }
  }
  
  // Get all configuration with decrypted values
  async getAllSecure() {
    const stored = await chrome.storage.local.get();
    const config = {};
    
    for (const [key, value] of Object.entries(stored)) {
      if (this.sensitiveKeys.includes(key)) {
        config[key] = await this.getSecureValue(key) || '';
      } else {
        config[key] = value;
      }
    }
    
    return config;
  }
  
  // Clear decrypted values from memory
  clearCache() {
    this.decryptedValues.clear();
    this.masterPassword = null;
  }

  // ==========================================
  // Domain helpers (login detection)
  // ==========================================

  // Normalize a URL to its hostname, stripping 'www.' prefix
  normalizeDomain(url) {
    try {
      const hostname = new URL(url).hostname;
      return hostname.replace(/^www\./, '');
    } catch {
      // Validate: must look like a domain (alphanumeric, dots, hyphens only, must contain a dot)
      if (!/^[a-zA-Z0-9.-]+$/.test(url) || !url.includes('.')) return url;
      return url.replace(/^www\./, '');
    }
  }

  // Check if a string is an IP address (v4 or v6)
  _isIPAddress(domain) {
    // IPv4: digits and dots only, 4 octets
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(domain)) return true;
    // IPv6: contains colons
    if (domain.includes(':')) return true;
    return false;
  }

  // Common multi-level TLDs where the last two parts are the TLD
  static MULTI_LEVEL_TLDS = new Set([
    'co.uk', 'co.jp', 'co.kr', 'co.in', 'co.nz', 'co.za', 'co.il',
    'com.br', 'com.au', 'com.mx', 'com.cn', 'com.tw', 'com.hk', 'com.sg',
    'com.ar', 'com.tr', 'com.eg', 'com.pk', 'com.ng', 'com.co',
    'gov.uk', 'gov.au', 'gov.in',
    'org.uk', 'org.au',
    'net.au', 'net.br',
    'ac.uk', 'ac.jp',
    'edu.au', 'edu.cn'
  ]);

  // Get parent domain (e.g., accounts.google.com -> google.com)
  getParentDomain(domain) {
    // No parent domain for IP addresses
    if (this._isIPAddress(domain)) return null;
    const parts = domain.split('.');
    if (parts.length <= 2) return domain;
    // Check for multi-level TLDs (e.g., mail.google.co.uk -> google.co.uk)
    const lastTwo = parts.slice(-2).join('.');
    if (SecureConfig.MULTI_LEVEL_TLDS.has(lastTwo)) {
      return parts.length > 3 ? parts.slice(-3).join('.') : domain;
    }
    return lastTwo;
  }

  // ==========================================
  // FSB's earlier vault (read-only, for converting it)
  // ==========================================
  //
  // FSB 0.9.95 and earlier kept logins and cards in a PIN-protected vault of
  // their own in chrome.storage.local. The FSB vault (extension/vault/)
  // replaced it, and nothing saves, lists or fills from this data any more.
  // What is left reads the old entries, with the old PIN, so the vault
  // service can convert them, and erases the ones the new vault holds.
  //
  // What the earlier vault stored:
  //   credentialVaultConfig  { version: 2, salt (base64, 32 bytes), verifier,
  //                            pinLength: 4 or 6, createdAt }. Vaults made
  //                            before PINs have version 1, no pinLength, and
  //                            a text passphrase instead of a PIN.
  //   cred_<host>            one login per host (no scheme, no port):
  //                            { username, password, notes, allowSubdomains,
  //                              domain, createdAt, updatedAt }
  //   payment_method_<id>    one card: { id, nickname, cardholderName,
  //                            cardNumber, cardBrand, expiryMonth (MM),
  //                            expiryYear (YYYY), cvv, billingName,
  //                            addressLine1, addressLine2, city, stateRegion,
  //                            postalCode, country, createdAt, updatedAt }
  // Each value is an encrypt() envelope whose password is the vault's
  // session key, base64(PBKDF2-SHA256(PIN, salt, 120,000 iterations,
  // 256 bits)); the verifier is FSB_CREDENTIAL_VAULT_V1 sealed the same way.
  // Logins saved before the vault existed used 'fsb-cred-' + the extension
  // id as the password instead, and some may still, so logins are tried with
  // both. While unlocked, the earlier vault kept its session key in
  // chrome.storage.session; it opens every old entry, so it is removed once
  // a conversion has run.

  static LEGACY_CREDENTIAL_PREFIX = 'cred_';
  static LEGACY_PAYMENT_PREFIX = 'payment_method_';
  static LEGACY_VAULT_CONFIG_KEY = 'credentialVaultConfig';
  static LEGACY_VAULT_VERIFIER = 'FSB_CREDENTIAL_VAULT_V1';
  static LEGACY_SESSION_KEYS = ['fsbCredentialVaultSessionKey', 'fsbPaymentAccessUnlocked'];
  static LEGACY_PIN_LENGTHS = [4, 6];
  static LEGACY_MAX_PASSPHRASE_LENGTH = 1024;
  // The latest time a JavaScript Date can hold, in milliseconds; a larger
  // stored value is not a time.
  static LEGACY_MAX_TIME = 8.64e15;

  // Pre-vault credentials were encrypted with a key derived from the extension id.
  _legacyExtensionPassword() {
    const extId = chrome.runtime?.id || 'fsb-local';
    return 'fsb-cred-' + extId;
  }

  async _deriveLegacyVaultKey(pin, saltBase64) {
    const salt = Uint8Array.from(atob(saltBase64), c => c.charCodeAt(0));
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      this._encoder.encode(pin),
      'PBKDF2',
      false,
      ['deriveBits']
    );
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt, iterations: 120000, hash: 'SHA-256' },
      keyMaterial,
      256
    );
    return btoa(String.fromCharCode(...new Uint8Array(bits)));
  }

  // Entries sorted by storage key, so they convert in the same order every time.
  async _legacyEntries() {
    const all = await chrome.storage.local.get();
    const logins = [];
    const cards = [];
    for (const [key, value] of Object.entries(all)) {
      if (key.startsWith(SecureConfig.LEGACY_CREDENTIAL_PREFIX)) logins.push([key, value]);
      else if (key.startsWith(SecureConfig.LEGACY_PAYMENT_PREFIX)) cards.push([key, value]);
    }
    const byKey = (a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
    logins.sort(byKey);
    cards.sort(byKey);
    return { config: all[SecureConfig.LEGACY_VAULT_CONFIG_KEY] || null, logins, cards };
  }

  // How the old vault opens: 'none' (no config: only logins from before the
  // vault, which need no secret), 'pin' (4 or 6 digits, as long as the stored
  // pinLength), or 'passphrase' (version 1, or no PIN length stored: text).
  _legacyUnlockKind(config) {
    if (!config) return 'none';
    if (config.version !== 1 && SecureConfig.LEGACY_PIN_LENGTHS.includes(config.pinLength)) return 'pin';
    return 'passphrase';
  }

  _isLegacyBase64(text) {
    if (typeof text !== 'string' || text.length === 0 || text.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(text)) return false;
    try {
      atob(text);
      return true;
    } catch (_error) {
      return false;
    }
  }

  // Whether the config holds a salt and verifier FSB could have written, so
  // that a failure to open the verifier can only mean a wrong PIN.
  _legacyConfigUsable(config) {
    if (!config || typeof config !== 'object' || !this._isLegacyBase64(config.salt)) return false;
    try {
      const sealed = JSON.parse(config.verifier);
      return !!sealed && ['encrypted', 'salt', 'iv'].every((name) => this._isLegacyBase64(sealed[name]));
    } catch (_error) {
      return false;
    }
  }

  _legacyTime(value) {
    return typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= SecureConfig.LEGACY_MAX_TIME
      ? value
      : null;
  }

  // The record in an envelope, opened with the first password that works, or
  // null when none does or what it holds is not a record.
  async _openLegacyRecord(value, passwords) {
    for (const password of passwords) {
      let text;
      try {
        text = await this.decrypt(value, password);
      } catch (_error) {
        continue; // Not this password.
      }
      try {
        const data = JSON.parse(text);
        return data && typeof data === 'object' && !Array.isArray(data) ? data : null;
      } catch (_error) {
        return null;
      }
    }
    return null;
  }

  // What is left of the old vault, without decrypting anything:
  // { present, pinProtected, pinLength, passphrase, logins, cards }.
  // passphrase: the old vault opens with text, not a PIN (pinLength null).
  async getLegacyVaultSummary() {
    const { config, logins, cards } = await this._legacyEntries();
    const unlock = this._legacyUnlockKind(config);
    return {
      present: logins.length > 0 || cards.length > 0,
      pinProtected: !!config,
      pinLength: unlock === 'pin' ? config.pinLength : null,
      passphrase: unlock === 'passphrase',
      logins: logins.length,
      cards: cards.length
    };
  }

  // Decrypts every old entry with the old vault's PIN (or passphrase; no
  // secret is needed when only pre-vault logins are left). Secrets stay in
  // the service worker, which converts them into the FSB vault.
  //
  // Returns { success: true, unlock, logins, cards, unreadableKeys,
  // unreadable } with each login as { storageKey, domain, username,
  // password, notes, allowSubdomains, createdAt, updatedAt } and each card as
  // { storageKey, id, nickname, cardholderName, cardNumber, cardBrand,
  // expiryMonth, expiryYear, cvv, billingName, addressLine1, addressLine2,
  // city, stateRegion, postalCode, country, createdAt, updatedAt }; times are
  // milliseconds, or null when the entry has none. unreadableKeys lists the
  // entries that did not open (unreadable is how many); they are left alone.
  // Failures: { success: false, errorCode: 'invalid_pin', reason: 'format' }
  // for a PIN of the wrong shape, reason 'wrong' when it does not open the
  // vault, and errorCode 'legacy_config_damaged' when the stored salt or
  // verifier is not one FSB wrote.
  async readLegacyVault(secret) {
    const { config, logins, cards } = await this._legacyEntries();
    const unlock = this._legacyUnlockKind(config);
    let vaultKey = null;

    if (unlock !== 'none') {
      const text = typeof secret === 'string' || typeof secret === 'number' ? String(secret) : '';
      const wellFormed = unlock === 'pin'
        ? text.length === config.pinLength && /^\d+$/.test(text)
        : text.length > 0 && text.length <= SecureConfig.LEGACY_MAX_PASSPHRASE_LENGTH;
      if (!wellFormed) {
        return {
          success: false,
          errorCode: 'invalid_pin',
          reason: 'format',
          error: unlock === 'pin'
            ? 'Enter the ' + config.pinLength + '-digit PIN of the earlier FSB vault'
            : 'Enter the passphrase of the earlier FSB vault'
        };
      }
      if (!this._legacyConfigUsable(config)) {
        return { success: false, errorCode: 'legacy_config_damaged', error: 'The earlier FSB vault is damaged' };
      }
      try {
        vaultKey = await this._deriveLegacyVaultKey(text, config.salt);
        const verifier = await this.decrypt(config.verifier, vaultKey);
        if (verifier !== SecureConfig.LEGACY_VAULT_VERIFIER) throw new Error('verifier mismatch');
      } catch (_error) {
        return { success: false, errorCode: 'invalid_pin', reason: 'wrong', error: unlock === 'pin' ? 'Incorrect PIN' : 'Incorrect passphrase' };
      }
    }

    const out = { success: true, unlock, logins: [], cards: [], unreadableKeys: [], unreadable: 0 };
    const loginPasswords = [vaultKey, this._legacyExtensionPassword()].filter(Boolean);

    for (const [key, value] of logins) {
      const data = await this._openLegacyRecord(value, loginPasswords);
      if (!data) {
        out.unreadableKeys.push(key);
        continue;
      }
      const createdAt = this._legacyTime(data.createdAt);
      out.logins.push({
        storageKey: key,
        domain: this.normalizeDomain(String(data.domain || key.slice(SecureConfig.LEGACY_CREDENTIAL_PREFIX.length))),
        username: String(data.username || ''),
        password: String(data.password || ''),
        notes: String(data.notes || ''),
        allowSubdomains: data.allowSubdomains === true,
        createdAt,
        updatedAt: this._legacyTime(data.updatedAt) || createdAt
      });
    }

    // Cards always needed the vault, so only its key opens them.
    for (const [key, value] of cards) {
      const data = vaultKey ? await this._openLegacyRecord(value, [vaultKey]) : null;
      if (!data) {
        out.unreadableKeys.push(key);
        continue;
      }
      const createdAt = this._legacyTime(data.createdAt);
      out.cards.push({
        storageKey: key,
        id: String(data.id || key.slice(SecureConfig.LEGACY_PAYMENT_PREFIX.length)),
        nickname: String(data.nickname || ''),
        cardholderName: String(data.cardholderName || ''),
        cardNumber: String(data.cardNumber || '').replace(/\D/g, ''),
        cardBrand: String(data.cardBrand || ''),
        expiryMonth: String(data.expiryMonth || ''),
        expiryYear: String(data.expiryYear || ''),
        cvv: String(data.cvv || '').replace(/\D/g, ''),
        billingName: String(data.billingName || ''),
        addressLine1: String(data.addressLine1 || ''),
        addressLine2: String(data.addressLine2 || ''),
        city: String(data.city || ''),
        stateRegion: String(data.stateRegion || ''),
        postalCode: String(data.postalCode || ''),
        country: String(data.country || ''),
        createdAt,
        updatedAt: this._legacyTime(data.updatedAt) || createdAt
      });
    }

    out.unreadable = out.unreadableKeys.length;
    return out;
  }

  // Removes the earlier vault's unlock state from session storage.
  async clearLegacySession() {
    try {
      await chrome.storage.session?.remove(SecureConfig.LEGACY_SESSION_KEYS);
    } catch (_error) {
      // Session storage may be unavailable; it clears on browser restart anyway.
    }
  }

  // Erase old vault entries. With no list, erases everything, including the
  // PIN verifier and any leftover session state. With a list, erases only
  // those entries, and the verifier and session state once nothing is left.
  async purgeLegacyVault(storageKeys = null) {
    const { logins, cards } = await this._legacyEntries();
    const existing = new Set([...logins, ...cards].map(([key]) => key));
    const targets = Array.isArray(storageKeys)
      ? [...new Set(storageKeys)].filter((key) => existing.has(key))
      : [...existing];
    if (targets.length > 0) await chrome.storage.local.remove(targets);

    const remaining = [...existing].filter((key) => !targets.includes(key));
    if (remaining.length === 0) {
      await chrome.storage.local.remove(SecureConfig.LEGACY_VAULT_CONFIG_KEY);
      await this.clearLegacySession();
    }
    return { success: true, removed: targets.length, remaining: remaining.length };
  }
}

// Export singleton
const secureConfig = new SecureConfig();

if (typeof self !== 'undefined') {
  self.secureConfig = secureConfig;
}

if (typeof window !== 'undefined') {
  window.BrowserAgentSecureConfig = secureConfig;
}
