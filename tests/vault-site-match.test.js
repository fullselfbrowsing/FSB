'use strict';

/**
 * Which FSB vault logins fill which pages (extension/vault/site-match.js).
 *
 *   1. Hosts: www., case, trailing dots, IDN, look-alikes, IP addresses,
 *      local-network names and the scheme a bare host takes.
 *   2. Ports (a bare host's port is read against the scheme it takes), and
 *      https logins never filling http pages.
 *   3. Subdomains follow KeePassXC's rule: allowed unless the entry is
 *      FSB_Match=exact, never under a public suffix, and never between
 *      sibling subdomains.
 *   4. The cases that once let a login leak to another site under the same
 *      suffix (maybank2u.com.my and evil.com.my, duckdns.org, shared hosting).
 *   5. Every website an entry names: URL and the KP2A_URL* fields.
 *   6. Ranking tiers, requireUnique and the candidates agents see, and
 *      results that never serialise an entry's secrets.
 *   7. resolveLogin's results, codes and messages, with and without a
 *      credential id.
 *   8. Recycle Bin, BrowserHideEntry and BrowserSkipAutoSubmit.
 *   9. The module loads as a classic script in a service-worker-shaped
 *      context.
 *
 * Run: node tests/vault-site-match.test.js
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const { createServiceWorkerContext, runInServiceWorker } = require('./helpers/vault-sw-context');

const ROOT = path.join(__dirname, '..');
const MODULE_PATH = path.join(ROOT, 'extension', 'vault', 'site-match.js');
const match = require(MODULE_PATH);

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

function equal(actual, expected, msg) {
  const same = JSON.stringify(actual) === JSON.stringify(expected);
  check(same, same ? msg : `${msg} (expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)})`);
}

let nextId = 1;
function login(url, options = {}) {
  const id = options.id || String(nextId++).padStart(32, '0');
  const fields = Object.assign({ Title: options.title || url, UserName: options.username || 'jane', URL: url }, options.fields || {});
  const customData = new Map();
  if (options.exact) customData.set('FSB_Match', { value: 'exact' });
  for (const [key, value] of Object.entries(options.customData || {})) customData.set(key, { value });
  return {
    id,
    fields,
    customData,
    modified: options.modified === undefined ? 1000 : options.modified,
    group: options.group === undefined ? 'FSB' : options.group,
    inRecycleBin: options.inRecycleBin === true,
  };
}

// How a single saved website matches a page; FSB_Match=exact when exact.
const tierOf = (url, page, exact = false) => {
  const best = match.matchEntry(login(url, { exact }), page);
  return best ? best.tier : null;
};

function checkHosts() {
  console.log('\n--- hosts ---');
  equal(tierOf('https://example.com', 'https://www.example.com/login'), 'exact', 'www. is ignored on the page');
  equal(tierOf('https://www.example.com', 'https://example.com'), 'exact', 'and on the website');
  equal(tierOf('https://EXAMPLE.com.', 'https://example.com'), 'exact', 'case and a trailing dot are ignored');
  equal(tierOf('https://bücher.example', 'https://xn--bcher-kva.example/'), 'exact', 'an IDN host matches its punycode form');
  equal(tierOf('example.com', 'https://example.com.evil.test'), null, 'a host that merely starts with the website does not match');
  equal(tierOf('example.com', 'https://notexample.com'), null, 'a host that merely ends with it does not match');
  equal(tierOf('example.com', 'https://evil-example.com'), null, 'nor one joined with a hyphen');

  equal(match.normalizeHostname('WWW.Example.COM.'), 'example.com', 'normalizeHostname lowercases and strips www. and the dot');
  equal(match.normalizeHostname('[::1]'), '[::1]', 'IPv6 literals pass unchanged');
  for (const bad of ['', 'exa mple.com', 'a..b', '.example.com', 'ex_ample.com', 'a'.repeat(254)]) {
    equal(match.normalizeHostname(bad), null, `${JSON.stringify(bad.length > 20 ? bad.slice(0, 20) + '...' : bad)} is not a host`);
  }

  equal(match.parseHostTarget('example.com').protocol, null, 'a bare host has no scheme');
  equal(match.parseHostTarget('http://example.com').protocol, 'http:', 'an http URL keeps its scheme');
  equal(match.parseHostTarget('localhost:3000'), { hostname: 'localhost', port: '3000', protocol: null }, 'a bare host may carry a port');
  for (const bad of ['chrome://settings', 'file:///etc/passwd', 'about:blank', 'javascript:alert(1)', 'mailto:jane@bank.com',
    'jane@bank.com', 'androidapp://com.example.app', 'ftp://example.com', 'data:text/html,hi', '', '   ', null, 42, 'x'.repeat(2049)]) {
    equal(match.parseHostTarget(bad), null, `${JSON.stringify(typeof bad === 'string' && bad.length > 30 ? bad.slice(0, 30) + '...' : bad)} is not a website`);
  }

  equal(match.defaultSchemeForHost('example.com'), 'https:', 'public hosts take https');
  equal(match.defaultSchemeForHost('192.168.1.1'), 'http:', 'IP addresses take http');
  equal(match.defaultSchemeForHost('localhost'), 'http:', 'localhost takes http');
  equal(match.defaultSchemeForHost('nas'), 'http:', 'single-label names take http');
  // Local-network names keep matching the plain-http pages they are served on.
  for (const host of ['nas.local', 'printer.lan', 'router.home.arpa', 'wiki.corp', 'app.localhost', 'git.internal', 'box.localdomain', 'files.intranet', 'tv.home']) {
    equal(match.defaultSchemeForHost(host), 'http:', `${host} takes http`);
  }
  for (const host of ['app.localhost.example.com', 'mylocal.com', 'dev.test', 'local.example.com']) {
    equal(match.defaultSchemeForHost(host), 'https:', `${host} takes https`);
  }
}

function checkPortsAndSchemes() {
  console.log('\n--- ports and schemes ---');
  equal(tierOf('http://localhost:3000', 'http://localhost:3000/login'), 'exact', 'an explicit port matches the same port');
  equal(tierOf('http://localhost:3000', 'http://localhost:4000'), null, 'and no other');
  equal(tierOf('http://localhost:3000', 'http://localhost'), null, 'nor the default port');
  equal(tierOf('http://localhost', 'http://localhost:3000'), null, 'a website without a port fills only the default port');
  equal(tierOf('example.com', 'https://example.com:8443/'), null, 'even for a bare host');
  equal(tierOf('https://example.com:443', 'https://example.com'), 'exact', 'an explicit default port is the default port');
  equal(tierOf('https://example.com:8443', 'https://example.com:8443/app'), 'exact', 'a non-default https port');
  equal(tierOf('http://example.com:8080', 'https://example.com:8080'), 'exact', 'an http website fills https on the same port');
  equal(tierOf('http://localhost:3000', 'http://app.localhost:3000'), 'subdomain', 'subdomains need the same port too');
  equal(tierOf('http://localhost:3000', 'http://app.localhost:4000'), null, 'and fail on another');

  equal(tierOf('https://bank.com', 'http://bank.com/login'), 'needs_https', 'an https login is never filled on an http page');
  equal(tierOf('https://bank.com', 'http://bank.com/login', true), 'needs_https', 'nor when it is exact-only');
  equal(tierOf('https://bank.com', 'http://login.bank.com'), 'needs_https', 'nor on an http subdomain');
  equal(tierOf('https://bank.com', 'http://login.bank.com', true), null, 'an exact-only https login does not match an http subdomain at all');
  equal(tierOf('https://bank.com', 'http://bank.com:8080'), null, 'needs_https needs the port rule to pass first');
  equal(tierOf('https://bank.com', 'https://bank.com'), 'exact', 'https fills https');
  equal(tierOf('http://intranet.test', 'https://intranet.test'), 'exact', 'an http website fills https');
  equal(tierOf('http://intranet.test', 'http://intranet.test'), 'exact', 'and http');

  // A bare host takes defaultSchemeForHost.
  equal(tierOf('example.com', 'https://example.com'), 'exact', 'a bare public host fills https');
  equal(tierOf('example.com', 'http://example.com'), 'needs_https', 'but is treated as https, so not plain http');
  equal(tierOf('192.168.1.1', 'http://192.168.1.1'), 'exact', 'a bare IP address fills http');
  equal(tierOf('192.168.1.1', 'https://192.168.1.1'), 'exact', 'and https');
  for (const host of ['nas.local', 'printer.lan', 'router.home.arpa', 'localhost']) {
    equal(tierOf(host, `http://${host}/`), 'exact', `bare ${host} fills its http page`);
  }

  // An explicit port is compared with the port the page is on.
  equal(tierOf('http://example.com:443', 'https://example.com/'), 'exact', 'an http website on 443 fills https on its default port');
  equal(tierOf('http://example.com:443', 'http://example.com/'), null, 'but not plain http on 80');
  equal(tierOf('https://example.com:80', 'http://example.com/'), 'needs_https', 'an https website on 80 is refused on http there');
  equal(match.matchSite('https://example.com', { hostname: 'example.com', port: '443', protocol: 'https:' }), 'exact',
    "a hand-built page on its scheme's default port counts as having none");
  equal(match.matchSite('http://localhost:3000', { hostname: 'localhost', port: 3000, protocol: 'http:' }), 'exact', 'a numeric port is read too');

  console.log('\n--- a bare host with a port ---');
  equal(match.parseHostTarget('nas.local:80'), { hostname: 'nas.local', port: '', protocol: null }, "nas.local:80 is on http's default port");
  equal(match.parseHostTarget('192.168.1.1:443'), { hostname: '192.168.1.1', port: '443', protocol: null }, "192.168.1.1:443 keeps 443, which is not http's default");
  equal(match.parseHostTarget('example.com:443'), { hostname: 'example.com', port: '', protocol: null }, "example.com:443 is on https's default port");
  equal(match.parseHostTarget('example.com:80'), { hostname: 'example.com', port: '80', protocol: null }, 'example.com:80 keeps 80');
  for (const host of ['192.168.1.1', 'nas.local', 'localhost', 'printer.lan', '[::1]']) {
    equal(tierOf(`${host}:443`, `http://${host}/`), null, `${host}:443 never fills plain http on port 80`);
    equal(tierOf(`${host}:443`, `https://${host}/`), 'exact', `${host}:443 fills https, which is on 443`);
    equal(tierOf(`${host}:443`, `http://${host}:443/`), 'exact', `and http on 443`);
    equal(tierOf(`${host}:80`, `http://${host}/`), 'exact', `${host}:80 fills its http page`);
    equal(tierOf(`${host}:80`, `http://${host}:8080/`), null, `${host}:80 does not fill another port`);
  }
  equal(match.matchSite('nas.local:443', 'http://nas.local/'), null, 'matchSite agrees for nas.local:443');
  equal(match.matchSite('localhost:80', 'http://localhost/'), 'exact', 'and for localhost:80');
  equal(tierOf('example.com:443', 'https://example.com/'), 'exact', 'example.com:443 fills https');
  equal(tierOf('example.com:80', 'http://example.com/'), 'needs_https', 'example.com:80 is https on port 80, so plain http is refused');
  equal(tierOf('example.com:80', 'https://example.com/'), null, 'and https on 443 is another port');

  equal(match.matchSite('https://example.com', 'chrome://settings'), null, 'non-web pages never match');
  equal(match.matchSite('https://example.com', 'example.com'), null, 'a page must carry its scheme');
  equal(match.parsePageUrl('https://Example.com:8443/x?y#z'), { hostname: 'example.com', port: '8443', protocol: 'https:' }, 'parsePageUrl');
  equal(match.matchSite('https://example.com', { hostname: 'WWW.Example.com', port: '', protocol: 'https:' }), 'exact',
    'a parsed page passed in is normalized again');
  equal(match.matchSite('https://example.com', { hostname: 'example.com', port: '', protocol: 'ftp:' }), null, 'and must be http(s)');
}

function checkIpAddresses() {
  console.log('\n--- IP addresses ---');
  equal(tierOf('http://10.0.0.5', 'http://10.0.0.6'), null, 'a neighbouring address does not match');
  equal(tierOf('http://10.0.0.5', 'http://10.0.0.5/admin'), 'exact', 'the same address matches');
  equal(tierOf('http://0.0.5', 'http://10.0.0.5'), null, 'an address is never a parent of another');
  equal(tierOf('http://[::1]:8080', 'http://[::1]:8080/'), 'exact', 'IPv6 with a port');
  equal(tierOf('http://[::1]', 'http://[::2]'), null, 'a different IPv6 address');
  equal(tierOf('http://127.0.0.1', 'http://localhost'), null, 'an address does not match a name for it');
  check(match.isIpHost('192.168.1.1') && match.isIpHost('[fe80::1]') && !match.isIpHost('1.2.3') && !match.isIpHost('example.com'), 'isIpHost');
  check(!match.allowsSubdomains('192.168.1.1') && !match.allowsSubdomains('[::1]'), 'IP addresses never allow subdomains');
}

function checkSubdomains() {
  console.log('\n--- subdomains ---');
  equal(tierOf('example.com', 'https://accounts.example.com'), 'subdomain', 'an entry without FSB_Match fills subdomains');
  equal(tierOf('example.com', 'https://a.b.example.com'), 'subdomain', 'at any depth');
  equal(tierOf('example.com', 'https://accounts.example.com', true), null, 'FSB_Match=exact refuses subdomains');
  equal(tierOf('example.com', 'https://example.com', true), 'exact', 'but fills the host itself');
  equal(tierOf('login.example.com', 'https://example.com'), null, 'a subdomain login never fills its parent');
  equal(tierOf('accounts.google.com', 'https://mail.google.com'), null, 'nor a sibling subdomain');
  equal(tierOf('shop.alpha.co.uk', 'https://login.alpha.co.uk'), null, 'siblings stay apart under a multi-level suffix too');
  equal(tierOf('alpha.co.uk', 'https://login.alpha.co.uk'), 'subdomain', 'a site under a multi-level suffix fills its subdomains');
  equal(tierOf('alpha.co.uk', 'https://beta.co.uk'), null, 'and never a neighbour under the suffix');

  for (const flag of ['exact', 'EXACT', ' exact ']) {
    const entry = login('example.com', { customData: { FSB_Match: flag } });
    equal(match.matchEntry(entry, 'https://accounts.example.com'), null, `FSB_Match=${JSON.stringify(flag)} is exact-only`);
  }
  check(match.isExactOnly({ FSB_Match: 'exact' }), 'FSB_Match may come from a plain object');
  check(match.isExactOnly(new Map([['FSB_Match', 'exact']])), 'or a Map of strings');
  check(!match.isExactOnly(new Map([['FSB_Match', { value: 'subdomains' }]])) && !match.isExactOnly(null), 'any other value allows subdomains');

  console.log('\n--- the public-suffix guard ---');
  for (const suffix of ['github.io', 'co.uk', 'com.au', 'vercel.app', 'netlify.app', 'pages.dev', 'up.railway.app', 'myshopify.com']) {
    equal(tierOf(suffix, `https://app.${suffix}`), null, `a website on ${suffix} itself never fills the sites under it`);
    equal(tierOf(`www.${suffix}`, `https://app.${suffix}`), null, `nor written as www.${suffix}`);
    equal(tierOf(suffix, `https://${suffix}`), 'exact', `${suffix} still fills itself`);
    equal(tierOf(`app.${suffix}`, `https://other.${suffix}`), null, `app.${suffix} does not fill other.${suffix}`);
    equal(tierOf(`app.${suffix}`, `https://docs.app.${suffix}`), 'subdomain', `app.${suffix} fills its own subdomains`);
    check(match.isPublicSuffix(suffix) && !match.allowsSubdomains(suffix), `${suffix} is a public suffix`);
  }
  check(!match.isPublicSuffix('example.com') && match.allowsSubdomains('example.com'), 'example.com is not a public suffix');

  console.log('\n--- local-network names ---');
  equal(tierOf('localhost', 'http://app.localhost'), 'subdomain', 'localhost fills its subdomains, all of which are this machine');
  equal(tierOf('nas.local', 'http://admin.nas.local'), 'subdomain', 'a named device fills its own subdomains');
  equal(tierOf('nas.local', 'http://printer.local'), null, 'but not another device on the network');
  for (const suffix of ['local', 'lan', 'home', 'home.arpa', 'internal', 'intranet', 'corp', 'localdomain']) {
    equal(tierOf(suffix, `http://device.${suffix}`), null, `a website on bare ${suffix} never fills the devices under it`);
    check(match.isPublicSuffix(suffix), `bare ${suffix} counts as a public suffix`);
  }
  check(!match.isPublicSuffix('localhost') && match.allowsSubdomains('localhost'), 'localhost is not one');
  equal(tierOf('nas', 'http://x.nas'), null, 'a single-label name that is not a local-network name allows no subdomains');
  check(match.LOCAL_NETWORK_SUFFIXES.includes('home.arpa') && Object.isFrozen(match.LOCAL_NETWORK_SUFFIXES), 'the local-network suffixes are a frozen list');
  check(match.PUBLIC_SUFFIXES.includes('github.io') && Object.isFrozen(match.PUBLIC_SUFFIXES), 'and so are the public suffixes');
}

function checkSuffixLeaks() {
  console.log('\n--- sites under a shared suffix stay apart ---');
  // With registrable-domain matching and an incomplete suffix list, each of
  // these logins was once released on the other host.
  for (const [saved, other] of [
    ['www.maybank2u.com.my', 'evil.com.my'],
    ['shop.tokopedia.co.id', 'evil.co.id'],
    ['www.vietcombank.com.vn', 'evil.com.vn'],
    ['www.example.ne.jp', 'evil.ne.jp'],
    ['www.gp.nhs.uk', 'evil.nhs.uk'],
    ['nas.duckdns.org', 'evil.duckdns.org'],
  ]) {
    equal(tierOf(saved, `https://${other}`), null, `${saved} does not fill ${other}`);
    equal(tierOf(saved, `https://login.${other}`), null, `nor login.${other}`);
  }
  equal(tierOf('www.maybank2u.com.my', 'https://shop.maybank2u.com.my'), 'subdomain', 'subdomains of the saved site still match');
  equal(tierOf('nas.duckdns.org', 'https://admin.nas.duckdns.org'), 'subdomain', 'a dynamic-DNS name fills its own subdomains');
  equal(tierOf('duckdns.org', 'https://evil.duckdns.org'), null, "the dynamic-DNS provider's own login never fills its customers' names");
  equal(tierOf('com.my', 'https://maybank2u.com.my'), null, 'a country suffix never fills the sites under it');

  // Public suffixes whose provider signs people in on the suffix itself:
  // a login imported for the provider must not fill its customers' sites.
  for (const suffix of ['pythonanywhere.com', 'myqnapcloud.com', 'carrd.co', 'dyndns.org', 'no-ip.org', 'hopto.org', 'freeddns.org',
    'synology.me', 'replit.dev', 'notion.site', 'square.site', 'framer.website', 'typedream.app', 'beget.app']) {
    equal(tierOf(`https://www.${suffix}/login/`, `https://evil.${suffix}`), null, `a login for www.${suffix} does not fill evil.${suffix}`);
    equal(tierOf(`https://www.${suffix}/login/`, `https://${suffix}/account`), 'exact', `but still fills ${suffix} itself`);
  }
  const leaking = match.PUBLIC_SUFFIXES.filter((suffix) => tierOf(suffix, `https://customer.${suffix}`) !== null);
  equal(leaking, [], 'no listed suffix fills a subdomain under it');
}

function checkExtraUrls() {
  console.log('\n--- URL and KP2A_URL fields ---');
  const entry = login('https://example.com', {
    fields: {
      KP2A_URL_10: 'https://ten.example',
      KP2A_URL: 'https://login.example.org',
      KP2A_URL_2: 'androidapp://com.example.app',
      KP2A_URL_1: 'https://example.net:8443',
      kp2a_url_3: 'https://not-an-extra-url.example',
      Notes: 'https://notes.example',
    },
  });
  equal(match.siteUrls(entry.fields), ['https://example.com', 'https://login.example.org', 'https://example.net:8443', 'androidapp://com.example.app', 'https://ten.example'],
    'URL first, then the KP2A_URL fields in order; other fields are not websites');
  equal(match.siteHosts(entry.fields), ['example.com', 'login.example.org', 'example.net:8443', 'ten.example'],
    'siteHosts lists the web hosts with their ports');
  equal(match.matchEntry(entry, 'https://example.net:8443/x'), { tier: 'exact', url: 'https://example.net:8443' }, 'an extra URL fills its page');
  equal(match.matchEntry(entry, 'https://sso.login.example.org'), { tier: 'subdomain', url: 'https://login.example.org' }, 'and its subdomains');
  equal(match.matchEntry(entry, 'https://com.example.app'), null, 'an app id is not a website');

  const mixed = login('https://example.com', { fields: { KP2A_URL: 'https://shop.example.com' } });
  equal(match.matchEntry(mixed, 'https://shop.example.com'), { tier: 'exact', url: 'https://shop.example.com' }, 'the best tier across all websites wins');
  const httpsAndHttp = login('https://bank.com', { fields: { KP2A_URL: 'http://legacy.bank.com' } });
  equal(match.matchEntry(httpsAndHttp, 'http://legacy.bank.com')?.tier, 'exact', 'a website that fills beats one that needs https');
  equal(match.matchEntry(httpsAndHttp, 'http://bank.com')?.tier, 'needs_https', 'needs_https when no website fills');

  const onlyExtra = login('', { fields: { KP2A_URL: 'https://example.com' } });
  equal(match.matchEntry(onlyExtra, 'https://example.com')?.tier, 'exact', 'an entry may name its websites only in KP2A_URL');
  equal(match.siteUrls({ URL: ' https://a.example ', KP2A_URL: 'https://a.example' }), ['https://a.example'], 'websites are trimmed and deduplicated');
  equal(match.siteUrls(new Map([['URL', 'https://a.example'], ['KP2A_URL', { getText: () => 'https://b.example' }]])),
    ['https://a.example', 'https://b.example'], 'fields may be a Map holding ProtectedValues');
  const many = { URL: 'https://0.example' };
  for (let i = 1; i < 100; i++) many[`KP2A_URL_${i}`] = `https://${i}.example`;
  equal(match.siteUrls(many).length, 64, 'at most 64 websites are read from one entry');
  equal(match.siteUrls(null), [], 'no fields, no websites');

  equal(match.siteUrlFor('https://www.Example.com:8443/login?next=1'), 'https://example.com:8443', 'siteUrlFor keeps scheme, host and port');
  equal(match.siteUrlFor('http://nas.local/'), 'http://nas.local', 'and an http page stays http');
  equal(match.siteUrlFor('nas.local'), 'http://nas.local', 'a bare local-network host takes http');
  equal(match.siteUrlFor('example.com'), 'https://example.com', 'a bare public host takes https');
  equal(match.siteUrlFor('chrome://settings'), null, 'a non-web page has no website');

  // A bare host's port survives being stored, and so does what it matches.
  equal(match.siteUrlFor('192.168.1.1:443'), 'http://192.168.1.1:443', "siteUrlFor keeps a bare host's port that is not its scheme's default");
  equal(match.siteUrlFor('nas.local:443'), 'http://nas.local:443', 'for a local-network name too');
  equal(match.siteUrlFor('nas.local:80'), 'http://nas.local', 'and drops one that is');
  equal(match.siteUrlFor('example.com:443'), 'https://example.com', "https's default port is dropped");
  equal(match.siteUrlFor('example.com:80'), 'https://example.com:80', 'port 80 on a public host is kept, with https');
  equal(match.siteHosts({ URL: '192.168.1.1:443', KP2A_URL: 'nas.local:80', KP2A_URL_1: 'example.com:443', KP2A_URL_2: 'localhost:443' }),
    ['192.168.1.1:443', 'nas.local', 'example.com', 'localhost:443'], 'siteHosts reads bare ports the same way');
  const pages = ['http://192.168.1.1/', 'https://192.168.1.1/', 'http://192.168.1.1:443/', 'http://nas.local/', 'https://nas.local/',
    'http://nas.local:443/', 'http://example.com/', 'https://example.com/', 'https://example.com:80/', 'http://localhost:3000/', 'http://localhost/'];
  for (const bare of ['192.168.1.1:443', 'nas.local:80', 'nas.local:443', 'example.com:443', 'example.com:80', 'localhost:3000']) {
    const stored = match.siteUrlFor(bare);
    const same = pages.every((page) => match.matchSite(stored, page) === match.matchSite(bare, page));
    check(same, `${bare} stored as ${stored} matches the same pages`);
  }
}

function checkRanking() {
  console.log('\n--- ranking and requireUnique ---');
  // Two logins FSB saved (this host only) and one imported entry, which
  // follows KeePassXC's rule and also fills subdomains.
  const exactOld = login('https://example.com', { title: 'Old', username: 'old', modified: 1000, group: 'Imported/Web', exact: true });
  const exactNew = login('https://example.com', { title: 'New', username: 'new', modified: new Date(5000), group: 'FSB', exact: true });
  const subNewest = login('example.com', { title: 'Parent', username: 'parent', modified: 9000 });
  const page = 'https://www.example.com/login';
  const pageSub = 'https://accounts.example.com/login';

  const ranked = match.rankLogins([exactOld, subNewest, exactNew], page);
  equal(ranked.matches.map((m) => [m.entry.fields.Title, m.tier]), [['Parent', 'exact'], ['New', 'exact'], ['Old', 'exact']],
    'on the host itself every one is exact, newest first');
  const rankedSub = match.rankLogins([exactOld, subNewest, exactNew], pageSub);
  equal(rankedSub.matches.map((m) => m.entry.fields.Title), ['Parent'], 'only the entry that allows subdomains fills a subdomain');

  const shop = login('https://shop.example.com', { title: 'Shop', modified: 1 });
  const parent = login('example.com', { title: 'Parent', modified: 99999 });
  const tiered = match.rankLogins([parent, shop], 'https://shop.example.com');
  equal(tiered.matches.map((m) => [m.entry.fields.Title, m.tier]), [['Shop', 'exact'], ['Parent', 'subdomain']],
    'an exact host outranks a newer subdomain match');

  const tieA = login('https://tie.example', { id: 'b'.repeat(32), modified: 7 });
  const tieB = login('https://tie.example', { id: 'a'.repeat(32), modified: 7 });
  equal(match.rankLogins([tieA, tieB], 'https://tie.example').matches.map((m) => m.entry.id[0]), ['a', 'b'], 'ties break by id');

  const unique = match.resolveLogin([parent, shop], 'https://shop.example.com', { requireUnique: true });
  check(unique.ok && unique.entry === shop && unique.tier === 'exact', 'one exact match beats any number of subdomain matches, even with requireUnique');

  const several = match.resolveLogin([exactOld, exactNew, subNewest], page, { requireUnique: true });
  equal([several.ok, several.code, several.host], [false, 'multiple_credentials', 'example.com'], 'several in the top tier give multiple_credentials');
  equal(several.candidates, [
    { id: subNewest.id, title: 'Parent', username: 'parent', group: 'FSB' },
    { id: exactNew.id, title: 'New', username: 'new', group: 'FSB' },
    { id: exactOld.id, title: 'Old', username: 'old', group: 'Imported/Web' },
  ], 'candidates come ranked, with id, title, username and group only');
  check(/credential_id/.test(several.message), 'the message says how to choose');

  const twoSub = match.resolveLogin([login('example.com', { modified: 1 }), login('example.com', { modified: 2 })], pageSub, { requireUnique: true });
  equal(twoSub.code, 'multiple_credentials', 'two subdomain matches are ambiguous too');
  const best = match.resolveLogin([exactOld, exactNew], page);
  check(best.ok && best.entry === exactNew && best.matches.length === 2, 'without requireUnique the newest exact match is used');

  const crowd = [];
  for (let i = 0; i < 15; i++) crowd.push(login('https://crowd.example', { modified: i }));
  equal(match.resolveLogin(crowd, 'https://crowd.example', { requireUnique: true }).candidates.length, 10, 'at most 10 candidates come back');

  console.log('\n--- results never carry secrets when serialised ---');
  const secretEntry = login('https://secret.example', {
    modified: 50, fields: { Password: 'secret-pw', otp: 'otpauth://totp/x?secret=AAAA', Notes: 'private note' },
  });
  const other = login('https://secret.example', { modified: 1 });
  const found = match.resolveLogin([other, secretEntry], 'https://secret.example/login');
  check(found.ok && found.entry === secretEntry && found.id === secretEntry.id, 'the entry to fill is on the result, under entry');
  equal(Object.keys(found), ['ok', 'id', 'tier', 'url', 'matches'], 'but not among its enumerable keys');
  equal(found.matches, [
    { id: secretEntry.id, tier: 'exact', url: 'https://secret.example' },
    { id: other.id, tier: 'exact', url: 'https://secret.example' },
  ], 'matches list ids, tiers and websites only');
  const ranked2 = match.rankLogins([secretEntry], 'https://secret.example');
  check(ranked2.matches[0].entry === secretEntry, 'rankLogins also keeps the entry under entry');
  const serialised = [
    JSON.stringify(found), JSON.stringify({ ...found }), JSON.stringify(structuredClone(found)),
    JSON.stringify(ranked2), JSON.stringify(structuredClone(ranked2)),
  ];
  check(serialised.every((text) => !text.includes('secret-pw') && !text.includes('otpauth') && !text.includes('private note')),
    'JSON.stringify, object spread and structured cloning carry no password, otp or notes');
  check({ ...found }.entry === undefined && structuredClone(found).entry === undefined, 'and drop the entry altogether');

  const long = login('https://long.example', { title: 't'.repeat(500), username: 'u'.repeat(500), fields: { Password: 'secret-pw', otp: 'otpauth://totp/x?secret=AAAA' } });
  const described = match.describeCandidate(long);
  equal(Object.keys(described), ['id', 'title', 'username', 'group'], 'a candidate carries no other field');
  check(described.title.length === 200 && described.username.length === 320, 'titles and usernames are clipped');
  check(!JSON.stringify(described).includes('secret-pw') && !JSON.stringify(described).includes('otpauth'), 'and no secret');
}

function checkResolve() {
  console.log('\n--- resolveLogin ---');
  const site = login('https://example.com');
  const bank = login('https://bank.com');
  const entries = [site, bank];

  equal([match.resolveLogin(entries, 'chrome://settings').code, match.resolveLogin(entries, '').code, match.resolveLogin(entries, 'example.com').code],
    ['invalid_request', 'invalid_request', 'invalid_request'], 'a page that is not an http(s) URL is invalid_request');
  const none = match.resolveLogin(entries, 'https://other.example/');
  equal([none.ok, none.code, none.host], [false, 'credential_not_found', 'other.example'], 'no match is credential_not_found');
  const insecure = match.resolveLogin(entries, 'http://bank.com/login');
  equal(insecure.code, 'credential_needs_https', 'an https login seen from an http page is credential_needs_https');
  check(/never fills/.test(insecure.message), 'and says FSB never fills it there');
  const plainHttp = match.resolveLogin(entries, 'http://other.example');
  check(plainHttp.code === 'credential_not_found' && /http:\/\/ page/.test(plainHttp.message), 'on an http page, not-found explains the https rule');
  // On an http subdomain the page's host is not where the login is saved,
  // so the message names only the scheme.
  const onSubById = match.resolveLogin(entries, 'http://login.bank.com', { id: bank.id });
  equal(onSubById.code, 'credential_needs_https', 'an https login seen from an http subdomain is credential_needs_https');
  check(/saved for https:\/\/ only/.test(onSubById.message) && !onSubById.message.includes('https://login.bank.com'),
    'and the message does not say it is saved for the subdomain');
  const onSub = match.resolveLogin(entries, 'http://login.bank.com');
  check(onSub.code === 'credential_needs_https' && /https:\/\/ only/.test(onSub.message) && !onSub.message.includes('https://login.bank.com'),
    'nor without a credential id');
  const withHttp = match.resolveLogin([bank, login('http://bank.com', { title: 'Plain' })], 'http://bank.com');
  check(withHttp.ok && withHttp.entry.fields.Title === 'Plain', 'an http login still fills when an https one is withheld');

  const byId = match.resolveLogin(entries, 'https://example.com', { id: site.id });
  check(byId.ok && byId.entry === site, 'a credential id that matches the page is used');
  const crowd = [login('https://example.com', { modified: 1 }), login('https://example.com', { modified: 2 })];
  const chosen = match.resolveLogin(crowd, 'https://example.com', { id: crowd[0].id, requireUnique: true });
  check(chosen.ok && chosen.entry === crowd[0], 'a credential id settles several matches');
  equal(match.resolveLogin(entries, 'https://example.com', { id: bank.id }).code, 'credential_domain_mismatch',
    'a credential id for another site is credential_domain_mismatch');
  equal(match.resolveLogin(entries, 'http://bank.com', { id: bank.id }).code, 'credential_needs_https',
    'a credential id saved for https on an http page is credential_needs_https');
  equal(match.resolveLogin(entries, 'https://example.com', { id: 'f'.repeat(32) }).code, 'credential_not_found',
    'an unknown credential id is credential_not_found');
  equal(match.resolveLogin(undefined, 'https://example.com').code, 'credential_not_found', 'no entries at all is credential_not_found');
  equal(match.resolveLogin('not a list', 'https://example.com').code, 'credential_not_found', 'and so is anything but an array');
}

function checkExclusions() {
  console.log('\n--- Recycle Bin and KeePassXC browser flags ---');
  const binned = login('https://example.com', { inRecycleBin: true, modified: 9 });
  const hidden = login('https://example.com', { customData: { BrowserHideEntry: 'true' }, modified: 8 });
  const shown = login('https://example.com', { modified: 1 });

  check(!match.isAgentVisible(binned) && !match.isAgentVisible(hidden) && match.isAgentVisible(shown), 'isAgentVisible');
  check(match.isHiddenFromAgents(new Map([['BrowserHideEntry', { value: 'True' }]])), 'BrowserHideEntry is read without regard to case');
  check(!match.isHiddenFromAgents(new Map([['BrowserHideEntry', { value: 'false' }]])) && !match.isHiddenFromAgents(undefined), 'false or absent shows the entry');
  check(match.skipsAutoSubmit(new Map([['BrowserSkipAutoSubmit', { value: 'true' }]])) && !match.skipsAutoSubmit(new Map()), 'skipsAutoSubmit');
  equal(match.customDataValue(new Map([['KeePassXC-Browser Settings', { value: '{"Allow":[]}' }]]), 'KeePassXC-Browser Settings'),
    '{"Allow":[]}', 'customDataValue reads kdbxweb CustomData items');
  check(match.isInRecycleBin(['root', 'bin', 'sub'], 'bin') && !match.isInRecycleBin(['root', 'web'], 'bin') && !match.isInRecycleBin(['root'], null),
    'isInRecycleBin checks the groups that hold an entry');

  const result = match.resolveLogin([binned, hidden, shown], 'https://example.com', { requireUnique: true });
  check(result.ok && result.entry === shown, 'binned and hidden entries are never filled or offered');
  equal(match.rankLogins([binned, hidden], 'https://example.com').matches.length, 0, 'rankLogins leaves them out');
  equal(match.resolveLogin([hidden], 'https://example.com', { id: hidden.id }).code, 'credential_not_found', 'not even by id');
  equal(match.rankLogins([binned, hidden, shown], 'https://example.com', { includeHidden: true }).matches.length, 3, 'includeHidden brings them back');
}

async function checkServiceWorker() {
  console.log('\n--- in a service-worker-shaped context ---');
  const context = createServiceWorkerContext();
  vm.runInContext(fs.readFileSync(MODULE_PATH, 'utf8'), context, { filename: 'extension/vault/site-match.js' });
  const result = await runInServiceWorker(context, (input) => {
    const api = self.FsbVaultSiteMatch;
    const entry = { id: input.id, fields: { URL: 'https://example.com', Title: 'Example', UserName: 'jane' }, customData: new Map(), modified: 1, group: 'FSB' };
    const resolved = api.resolveLogin([entry], 'https://accounts.example.com', { requireUnique: true });
    return {
      loaded: !!api && Object.isFrozen(api),
      noModule: typeof module === 'undefined',
      resolved: { ok: resolved.ok, tier: resolved.tier, id: resolved.entry && resolved.entry.id },
      needsHttps: api.matchSite('https://example.com', 'http://example.com'),
    };
  }, { id: 'c'.repeat(32) });
  check(result.loaded, 'the classic script sets a frozen self.FsbVaultSiteMatch');
  check(result.noModule, 'without module or exports, as in the service worker');
  equal(result.resolved, { ok: true, tier: 'subdomain', id: 'c'.repeat(32) }, 'and resolves a login there');
  equal(result.needsHttps, 'needs_https', 'with the https rule');
}

async function main() {
  checkHosts();
  checkPortsAndSchemes();
  checkIpAddresses();
  checkSubdomains();
  checkSuffixLeaks();
  checkExtraUrls();
  checkRanking();
  checkResolve();
  checkExclusions();
  await checkServiceWorker();
  console.log(`\nvault-site-match: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((error) => {
  console.error('vault-site-match: crashed:', error && error.stack ? error.stack : error);
  process.exit(1);
});
