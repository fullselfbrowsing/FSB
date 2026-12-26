// extension/utils/upload-path-denylist.js
// Phase 34 (UPLOAD-04) -- sensitive-path denylist for the upload_file tool.
//
// Security posture A: block uploading well-known sensitive files/dirs (private
// keys, credential stores, env files, keychains, the FSB vault) to web forms.
// This is a PURE string policy (no filesystem access) so it runs at the shared
// background chokepoint reached by BOTH front doors (MCP + autopilot), and the
// guarantee cannot be bypassed by one path. Dual-export IIFE, zero deps. The
// reason tokens are content-free (no path echoed) so they are safe to audit.
//
// Posture: denylist (block sensitive), not allowlist. It is a backstop against
// an agent being talked into exfiltrating a secret, NOT a complete sandbox.
(function (global) {
  'use strict';

  // Directory segments that must never be uploaded (matched anywhere in path).
  var DENY_DIR_SEGMENTS = [
    '/.ssh/', '/.aws/', '/.gnupg/', '/.gpg/', '/.kube/', '/.docker/',
    '/.config/gcloud/', '/.config/gh/', '/.azure/', '/.password-store/',
    '/library/keychains/', '/.local/share/keyrings/', '/var/run/secrets/',
    '/.fsb/', '/.fsb-vault/',
    // Browser profiles: cookies, saved passwords, and what extensions keep,
    // FSB's own keys and vault among them. Without a closing slash an entry
    // also covers the beta, developer and nightly folders beside it.
    '/library/application support/google/chrome', '/library/application support/microsoft edge',
    '/library/application support/bravesoftware/', '/library/application support/arc/',
    '/library/application support/chromium/', '/library/application support/vivaldi',
    '/library/application support/com.operasoftware.', '/library/application support/firefox/',
    '/library/safari/', '/library/containers/com.apple.safari',
    '/appdata/local/google/chrome', '/appdata/local/microsoft/edge', '/appdata/local/bravesoftware/',
    '/appdata/local/packages/thebrowsercompany.arc', '/appdata/local/chromium/', '/appdata/local/vivaldi/',
    '/appdata/roaming/opera software/', '/appdata/local/mozilla/', '/appdata/roaming/mozilla/',
    '/.config/google-chrome', '/.config/microsoft-edge', '/.config/bravesoftware/', '/.config/chromium/',
    '/.config/vivaldi', '/.config/opera/', '/.mozilla/', '/snap/chromium/', '/snap/firefox/', '/snap/brave/',
    '/.var/app/com.google.chrome', '/.var/app/com.microsoft.edge', '/.var/app/com.brave.browser/',
    '/.var/app/org.chromium.chromium/', '/.var/app/org.mozilla.firefox/',
    // A Chromium profile kept anywhere else: where it stores its extensions' data.
    '/local extension settings/', '/indexeddb/chrome-extension_'
  ];

  // Exact basenames that must never be uploaded.
  var DENY_BASENAMES = [
    '.env', 'id_rsa', 'id_dsa', 'id_ecdsa', 'id_ed25519', '.netrc', '.pgpass',
    '.npmrc', '.pypirc', 'credentials', 'shadow', 'sudoers', 'secrets.json',
    'wallet.dat', '.git-credentials', '.dockercfg', '.bash_history', '.zsh_history'
  ];

  // Basename prefixes (e.g. ".env.local", ".env.production").
  var DENY_BASENAME_PREFIXES = ['.env.'];

  // Extensions that are almost always secret material.
  var DENY_SUFFIXES = ['.pem', '.key', '.p12', '.pfx', '.keystore', '.jks', '.asc', '.kdbx'];

  // Absolute system secret stores.
  var DENY_ABS_PREFIXES = ['/etc/ssl/private/', '/etc/shadow', '/etc/sudoers', '/proc/'];

  // MCP capture_screenshot returns a managed file that can be passed to
  // upload_file after the MCP server attests it. The filename shape narrows
  // that private exception; every other /.fsb/ path remains denied.
  var MANAGED_SCREENSHOT_PATH = /\/\.fsb\/screenshots\/fsb-screenshot-[0-9]+-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.png$/i;

  function normalize(p) {
    return String(p == null ? '' : p).replace(/\\+/g, '/');
  }

  // "Google//Chrome" and "Google/x/../Chrome" are the folder Google/Chrome.
  function withoutDots(path) {
    var parts = path.split('/');
    var kept = [];
    for (var i = 0; i < parts.length; i++) {
      var last = i === parts.length - 1;
      if ((parts[i] === '' && i > 0 && !last) || parts[i] === '.') continue;
      if (parts[i] === '..') { if (kept.length > 1) kept.pop(); continue; }
      kept.push(parts[i]);
    }
    return kept.join('/');
  }

  function basenameOf(p) {
    var s = normalize(p).replace(/\/+$/, '');
    var parts = s.split('/');
    var base = parts[parts.length - 1] || '';
    // Win32 strips trailing dots/spaces, so "id_rsa " / "credentials." resolve to
    // the real secret file; strip them so they cannot bypass the basename/suffix
    // gates (a genuine exfiltration bypass on Windows otherwise).
    return base.replace(/[ .]+$/, '');
  }

  function endsWith(s, suffix) {
    return s.length >= suffix.length && s.lastIndexOf(suffix) === s.length - suffix.length;
  }

  /**
   * Classify an absolute file path for upload eligibility.
   * @param {string} filePath
   * @returns {{denied: boolean, reason: string}} reason is a content-free token.
   */
  function classify(filePath, options) {
    var given = normalize(filePath);
    var verdict = classifyPath(given, options);
    return verdict.denied ? verdict : classifyPath(withoutDots(given), options);
  }

  function classifyPath(path, options) {
    var lower = path.toLowerCase();
    var baseLower = basenameOf(path).toLowerCase();
    var managedScreenshot = options && options.allowManagedScreenshot === true &&
      MANAGED_SCREENSHOT_PATH.test(lower);

    for (var a = 0; a < DENY_ABS_PREFIXES.length; a++) {
      if (lower.indexOf(DENY_ABS_PREFIXES[a]) === 0) return { denied: true, reason: 'system-secret-store' };
    }
    for (var d = 0; d < DENY_DIR_SEGMENTS.length; d++) {
      if (lower.indexOf(DENY_DIR_SEGMENTS[d]) === -1) continue;
      if (managedScreenshot && DENY_DIR_SEGMENTS[d] === '/.fsb/') continue;
      return { denied: true, reason: 'sensitive-directory' };
    }
    for (var b = 0; b < DENY_BASENAMES.length; b++) {
      if (baseLower === DENY_BASENAMES[b]) return { denied: true, reason: 'sensitive-filename' };
    }
    for (var p = 0; p < DENY_BASENAME_PREFIXES.length; p++) {
      if (baseLower.indexOf(DENY_BASENAME_PREFIXES[p]) === 0) return { denied: true, reason: 'sensitive-filename' };
    }
    for (var s = 0; s < DENY_SUFFIXES.length; s++) {
      if (endsWith(baseLower, DENY_SUFFIXES[s])) return { denied: true, reason: 'secret-extension' };
    }
    return { denied: false, reason: '' };
  }

  function isDenied(filePath, options) {
    return classify(filePath, options).denied;
  }

  // Is this a usable absolute path? (CDP setFileInputFiles needs absolute paths;
  // the background SW cannot expand ~ or resolve relative paths.)
  function isAbsolutePath(filePath) {
    var s = normalize(filePath);
    if (!s) return false;
    if (s.charAt(0) === '/') return true;              // POSIX
    if (/^[A-Za-z]:\//.test(s)) return true;           // Windows drive
    return false;
  }

  // Test seam (mirrors service-denylist._setForTest conventions).
  function _setForTest(overrides) {
    if (!overrides) return;
    if (Array.isArray(overrides.dirSegments)) DENY_DIR_SEGMENTS = overrides.dirSegments;
    if (Array.isArray(overrides.basenames)) DENY_BASENAMES = overrides.basenames;
    if (Array.isArray(overrides.suffixes)) DENY_SUFFIXES = overrides.suffixes;
  }

  var exportsObj = {
    classify: classify,
    isDenied: isDenied,
    isAbsolutePath: isAbsolutePath,
    basenameOf: basenameOf,
    _setForTest: _setForTest
  };

  global.FsbUploadPathDenylist = exportsObj;
  if (typeof module !== 'undefined' && module.exports) module.exports = exportsObj;
})(typeof globalThis !== 'undefined' ? globalThis : this);
