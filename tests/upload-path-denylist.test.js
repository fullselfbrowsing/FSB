'use strict';

/**
 * Phase 34 (UPLOAD-04) -- sensitive-path denylist unit test.
 *
 * The denylist is the security backstop for upload_file (posture A): it runs at
 * the shared background chokepoint so neither front door (MCP / autopilot) can
 * upload a secret. Pure string policy, so fully node-testable.
 *
 * Run: node tests/upload-path-denylist.test.js
 */

const denylist = require('../extension/utils/upload-path-denylist.js');

let passed = 0;
let failed = 0;
function check(cond, msg) {
  if (cond) { passed += 1; console.log('  PASS:', msg); }
  else { failed += 1; console.error('  FAIL:', msg); }
}

console.log('\n--- upload-path-denylist (Phase 34) ---');

// --- denied: sensitive directories ---
check(denylist.isDenied('/Users/me/.ssh/id_rsa'), '~/.ssh/id_rsa is denied');
check(denylist.isDenied('/Users/me/.aws/credentials'), '~/.aws/credentials is denied');
check(denylist.isDenied('/home/u/.gnupg/secring.gpg'), '~/.gnupg/* is denied');
check(denylist.isDenied('/Users/me/Library/Keychains/login.keychain-db'), 'macOS keychain is denied');
check(denylist.isDenied('/home/u/.fsb-vault/keys.json'), 'FSB vault is denied');
check(denylist.isDenied('/Users/me/.fsb/bridge-auth.json'), 'other FSB private state is denied');
check(denylist.isDenied('/Users/me/.fsb/screenshots/unmanaged.png'), 'unmanaged files in the screenshot directory are denied');
check(denylist.isDenied('/Users/me/.fsb/screenshots/fsb-screenshot-1723650000000-not-a-uuid.png'),
  'lookalike managed screenshot names remain denied');

// --- denied: sensitive filenames / prefixes ---
check(denylist.isDenied('/home/u/project/.env'), '.env is denied');
check(denylist.isDenied('/home/u/project/.env.production'), '.env.production is denied');
check(denylist.isDenied('/srv/app/id_ed25519'), 'id_ed25519 is denied');
check(denylist.isDenied('/home/u/.npmrc'), '.npmrc is denied');

// --- denied: secret extensions ---
check(denylist.isDenied('/home/u/certs/server.pem'), '*.pem is denied');
check(denylist.isDenied('/home/u/certs/server.key'), '*.key is denied');
check(denylist.isDenied('/home/u/vault.kdbx'), '*.kdbx is denied');

// --- denied: system secret stores ---
check(denylist.isDenied('/etc/shadow'), '/etc/shadow is denied');
check(denylist.isDenied('/etc/ssl/private/server.crt'), '/etc/ssl/private/* is denied');

// --- case-insensitive ---
check(denylist.isDenied('/Users/Me/.SSH/ID_RSA'), 'denylist is case-insensitive');

// --- WR-01: Win32 trailing dot/space cannot bypass (resolves to the real file) ---
check(denylist.isDenied('/Users/me/proj/id_rsa '), 'trailing-space basename cannot bypass');
check(denylist.isDenied('/Users/me/proj/credentials.'), 'trailing-dot basename cannot bypass');
check(denylist.isDenied('C:\\proj\\server.pem '), 'trailing-space secret extension cannot bypass');

// --- WR-02: additional sensitive files / dirs ---
check(denylist.isDenied('/Users/me/.git-credentials'), '.git-credentials denied');
check(denylist.isDenied('/home/u/.bash_history'), '.bash_history denied');
check(denylist.isDenied('/var/run/secrets/kubernetes.io/serviceaccount/token'), 'k8s service-account token dir denied');
check(denylist.isDenied('/proc/self/environ'), '/proc/* denied (env-var leak)');
check(!denylist.isDenied('/Users/me/process-notes/report.pdf'), '/process-* is NOT mistaken for /proc/');

// --- denied: browser profiles, which hold cookies, passwords and what FSB saves ---
for (const file of [
  '/Users/me/Library/Application Support/Google/Chrome/Default/Cookies',
  '/Users/me/Library/Application Support/Google/Chrome Canary/Default/Login Data',
  '/Users/me/Library/Application Support/Microsoft Edge/Default/History',
  '/Users/me/Library/Application Support/BraveSoftware/Brave-Browser/Default/Cookies',
  '/Users/me/Library/Application Support/Arc/User Data/Default/Cookies',
  '/Users/me/Library/Application Support/Chromium/Default/Preferences',
  '/Users/me/Library/Application Support/Vivaldi/Default/Cookies',
  '/Users/me/Library/Application Support/com.operasoftware.Opera/Cookies',
  '/Users/me/Library/Application Support/Firefox/Profiles/a.default/logins.json',
  '/Users/me/Library/Safari/History.db',
  '/Users/me/Library/Containers/com.apple.Safari/Data/Library/Cookies/Cookies.binarycookies',
  'C:\\Users\\me\\AppData\\Local\\Google\\Chrome\\User Data\\Default\\Network\\Cookies',
  'C:\\Users\\me\\AppData\\Local\\Microsoft\\Edge\\User Data\\Default\\Login Data',
  'C:\\Users\\me\\AppData\\Local\\BraveSoftware\\Brave-Browser\\User Data\\Local State',
  'C:\\Users\\me\\AppData\\Local\\Packages\\TheBrowserCompany.Arc_abc\\LocalCache\\Local\\Arc\\User Data\\Default\\Cookies',
  'C:\\Users\\me\\AppData\\Local\\Chromium\\User Data\\Default\\Cookies',
  'C:\\Users\\me\\AppData\\Roaming\\Opera Software\\Opera Stable\\Cookies',
  'C:\\Users\\me\\AppData\\Roaming\\Mozilla\\Firefox\\Profiles\\a.default\\key4.db',
  '/home/u/.config/google-chrome/Default/Cookies',
  '/home/u/.config/google-chrome-beta/Default/Cookies',
  '/home/u/.config/microsoft-edge/Default/Cookies',
  '/home/u/.config/BraveSoftware/Brave-Browser/Default/Cookies',
  '/home/u/.config/chromium/Default/Cookies',
  '/home/u/.config/opera/Cookies',
  '/home/u/.mozilla/firefox/a.default/cookies.sqlite',
  '/home/u/snap/chromium/common/chromium/Default/Cookies',
  '/home/u/snap/firefox/common/.mozilla/firefox/a.default/cookies.sqlite',
  '/home/u/.var/app/com.google.Chrome/config/google-chrome/Default/Cookies',
  '/home/u/.var/app/org.mozilla.firefox/data/file',
  '/srv/profiles/work/Default/Local Extension Settings/abcdefghijklmnop/000003.log',
  '/srv/profiles/work/Default/IndexedDB/chrome-extension_abcdefghijklmnop_0.indexeddb.leveldb/000003.log'
]) check(denylist.classify(file).reason === 'sensitive-directory', `browser profile denied: ${file.split(/[\\/]/).slice(3, 8).join('/')}`);
check(!denylist.isDenied('/home/u/.config/operator/values.yaml'), 'a folder that only starts like a browser\'s is allowed');
check(!denylist.isDenied('/Users/me/Documents/Google/Chrome notes.pdf'), 'a document about Chrome is allowed');

// --- the folder a path means, not how it is spelled ---
for (const file of [
  '/Users/me/Library/Application Support/Google//Chrome/Default/Cookies',
  '/Users/me/Library/Application Support/Google/./Chrome/Default/Cookies',
  '/Users/me/Library/Application Support/Google/x/../Chrome/Default/Cookies',
  '/Users/me/Library//Keychains/login.keychain-db',
  '/Users/me/x/../../../etc/shadow',
  '/Users/me/.ssh/../notes.txt'
]) check(denylist.isDenied(file), `denied however it is spelled: ${file}`);
check(!denylist.isDenied('/Users/me/Documents//2026/./resume.pdf'), 'an ordinary path with extra slashes stays allowed');
check(denylist.isAbsolutePath('/Users/me//a.pdf') && !denylist.isAbsolutePath('./a.pdf'), 'the absolute-path gate is unchanged');

// --- allowed: ordinary uploadable files ---
check(!denylist.isDenied('/Users/me/Documents/resume.pdf'), 'resume.pdf is allowed');
check(!denylist.isDenied('/Users/me/Pictures/photo.png'), 'photo.png is allowed');
check(!denylist.isDenied('/tmp/report.docx'), 'report.docx is allowed');
check(!denylist.isDenied('/Users/me/Downloads/invoice.xlsx'), 'invoice.xlsx is allowed');
const managedScreenshot = '/Users/me/.fsb/screenshots/fsb-screenshot-1723650000000-550e8400-e29b-41d4-a716-446655440000.png';
const managedOptions = { allowManagedScreenshot: true };
check(denylist.isDenied(managedScreenshot),
  'managed MCP screenshot path is denied without server attestation');
check(!denylist.isDenied(managedScreenshot, managedOptions),
  'attested managed MCP screenshot path is directly uploadable');
check(!denylist.isDenied('C:\\Users\\me\\.fsb\\screenshots\\fsb-screenshot-1723650000000-550e8400-e29b-41d4-a716-446655440000.png', managedOptions),
  'attested managed MCP screenshot path is directly uploadable on Windows');
check(denylist.isDenied('/Users/me/.ssh/.fsb/screenshots/fsb-screenshot-1723650000000-550e8400-e29b-41d4-a716-446655440000.png', managedOptions),
  'attestation does not bypass another sensitive parent directory');
check(denylist.isDenied('/etc/ssl/private/.fsb/screenshots/fsb-screenshot-1723650000000-550e8400-e29b-41d4-a716-446655440000.png', managedOptions),
  'attestation does not bypass a system secret store');

// --- reasons are content-free tokens (safe to audit, no path echoed) ---
check(denylist.classify('/Users/me/.ssh/id_rsa').reason === 'sensitive-directory', 'dir reason token');
check(denylist.classify('/home/u/certs/server.pem').reason === 'secret-extension', 'extension reason token');
check(denylist.classify('/home/u/Documents/resume.pdf').reason === '', 'allowed reason is empty');

// --- absolute-path gate ---
check(denylist.isAbsolutePath('/Users/me/a.pdf'), 'POSIX absolute path recognized');
check(denylist.isAbsolutePath('C:\\Users\\me\\a.pdf'), 'Windows absolute path recognized');
check(!denylist.isAbsolutePath('relative/a.pdf'), 'relative path rejected');
check(!denylist.isAbsolutePath('~/a.pdf'), 'tilde path rejected (SW cannot expand ~)');

// --- basename helper (cross-platform) ---
check(denylist.basenameOf('/a/b/c.txt') === 'c.txt', 'basenameOf posix');
check(denylist.basenameOf('C:\\Users\\me\\id_rsa') === 'id_rsa', 'basenameOf windows');

console.log(`\nupload-path-denylist: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
