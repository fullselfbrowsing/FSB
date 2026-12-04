/**
 * Which FSB vault logins belong to the page in a tab.
 *
 * A login is filled only on a page one of its websites matches. An entry
 * names its websites in URL and in every field whose name starts with
 * KP2A_URL (KP2A_URL, KP2A_URL_1, ...), the extra-URL fields KeePassXC and
 * Keepass2Android use. The rule follows KeePassXC's browser integration, so a
 * database fills the same pages in both apps:
 *   - Only http and https pages are considered.
 *   - A website saved without a scheme takes defaultSchemeForHost: http for
 *     IP addresses, single-label and local-network names, https otherwise.
 *     A port it carries is read against that scheme, so "nas.local:80" is
 *     http://nas.local and "192.168.1.1:443" is http://192.168.1.1:443.
 *   - A website saved with https never fills an http page. That comes back
 *     as its own result, needs_https, so callers refuse with
 *     credential_needs_https rather than offer to type the login there. A
 *     website saved with http fills either.
 *   - A website with a port fills only pages on that port, where a page
 *     without a port is on its scheme's default (80 for http, 443 for
 *     https). A website without a port fills only pages without one.
 *   - IP addresses match only themselves.
 *   - Otherwise the page's host must equal the website's host, or be a
 *     subdomain of it. Subdomains count only when the entry is not marked
 *     FSB_Match=exact (logins FSB saves are, unless the person allows
 *     subdomains), the website's host is not a public suffix (github.io,
 *     co.uk), and it has two or more labels or is a local-network name.
 *   - A leading "www." is ignored on both sides.
 * There is no matching between sibling subdomains: a login for
 * accounts.example.com does not fill mail.example.com.
 *
 * KeePassXC looks public suffixes up in the whole Public Suffix List. FSB
 * keeps part of that list in PUBLIC_SUFFIXES below, so for a suffix missing
 * there FSB may fill a subdomain KeePassXC would not.
 *
 * Ranking: an exact host beats a subdomain; within each tier the most
 * recently modified entry comes first.
 *
 * Entries passed to matchEntry, rankLogins and resolveLogin are plain objects:
 *   {
 *     id:           the entry UUID as 32 lowercase hex characters,
 *     fields:       field name -> string (URL, KP2A_URL*, Title, UserName),
 *                   as an object or a Map; ProtectedValues are read with
 *                   getText(), and secrets are never needed here,
 *     customData:   the entry's CustomData, as a Map of key -> { value } (as
 *                   kdbxweb keeps it) or key -> string, or a plain object,
 *     modified:     last modification time, a Date or milliseconds,
 *     group:        the group's display path, shown with candidates,
 *     inRecycleBin: true when the entry is inside the Recycle Bin,
 *   }
 * Entries in the Recycle Bin or marked BrowserHideEntry are left out unless
 * includeHidden is set; isAgentVisible gives the same answer for lists.
 * Expiry times are not checked here: a caller that keeps expired entries
 * from agents drops them before matching.
 *
 * Results from rankLogins and resolveLogin hold the matched entry, secrets
 * and all, in a non-enumerable `entry` property, so JSON.stringify, object
 * spread and structured cloning leave it out. Read the fields to fill from
 * it; never copy it into a reply.
 *
 * Loads as a classic script (importScripts in the service worker, or a
 * <script> tag), where it sets self.FsbVaultSiteMatch, and under Node's
 * require.
 */
(function initFsbVaultSiteMatch(root) {
  'use strict';

  // Suffixes under which unrelated parties each get their own name, taken
  // from the Public Suffix List (publicsuffix.org). A website whose host is
  // one of these never matches the hosts under it. That matters most where
  // the provider's own sign-in page sits on the suffix itself (a login saved
  // for pythonanywhere.com must not fill evil.pythonanywhere.com), so add
  // such a suffix whenever one comes up. Adding an entry only ever makes
  // matching stricter.
  const PUBLIC_SUFFIXES = new Set([
    // Multi-level country suffixes.
    'co.uk', 'co.jp', 'co.kr', 'co.in', 'co.nz', 'co.za', 'co.il', 'co.id',
    'com.br', 'com.au', 'com.mx', 'com.cn', 'com.tw', 'com.hk', 'com.sg',
    'com.ar', 'com.tr', 'com.eg', 'com.pk', 'com.ng', 'com.co', 'com.my', 'com.vn',
    'gov.uk', 'gov.au', 'gov.in',
    'org.uk', 'org.au',
    'net.au', 'net.br',
    'ac.uk', 'ac.jp', 'ne.jp', 'nhs.uk',
    'edu.au', 'edu.cn',
    // Shared hosting and site builders, where every customer gets a subdomain.
    'github.io', 'githubusercontent.com', 'gitlab.io', 'bitbucket.io', 'codeberg.page',
    'vercel.app', 'now.sh', 'netlify.app', 'pages.dev', 'workers.dev', 'r2.dev',
    'web.app', 'firebaseapp.com', 'appspot.com', 'blogspot.com', 'run.app', 'cloudfunctions.net',
    'herokuapp.com', 'onrender.com', 'fly.dev', 'up.railway.app', 'deno.dev',
    'azurewebsites.net', 'azurestaticapps.net', 'cloudfront.net', 'amplifyapp.com',
    's3.amazonaws.com', 'elasticbeanstalk.com', 'supabase.co', 'trycloudflare.com',
    'glitch.me', 'surge.sh', 'repl.co', 'replit.dev', 'readthedocs.io', 'webflow.io', 'csb.app',
    'pythonanywhere.com', 'beget.app',
    'myshopify.com', 'wixsite.com', 'neocities.org', 'carrd.co', 'notion.site', 'square.site',
    'framer.website', 'typedream.app',
    'ngrok.io', 'ngrok.app', 'ngrok-free.app',
    // Dynamic DNS and the names NAS and router makers hand out.
    'duckdns.org', 'ddns.net', 'dyndns.org', 'no-ip.org', 'hopto.org', 'zapto.org', 'sytes.net',
    'freeddns.org', 'dynu.net', 'dynv6.net', 'dedyn.io',
    'myqnapcloud.com', 'synology.me', 'myds.me', 'diskstation.me', 'dscloud.me', 'i234.me',
    'myfritz.net',
  ]);

  // Names that resolve only on a local network: mDNS (.local), home.arpa
  // (RFC 8375), ICANN's reserved .internal, and the suffixes routers and
  // intranets commonly use.
  const LOCAL_NETWORK_SUFFIXES = Object.freeze([
    'local', 'localhost', 'localdomain', 'lan', 'home', 'home.arpa', 'internal', 'intranet', 'corp',
  ]);

  const MATCH = Object.freeze({ EXACT: 'exact', SUBDOMAIN: 'subdomain', NEEDS_HTTPS: 'needs_https' });
  const TIER_ORDER = Object.freeze({ exact: 0, subdomain: 1, needs_https: 2 });
  const DEFAULT_PORTS = Object.freeze({ 'http:': '80', 'https:': '443' });

  const HOST_PATTERN = /^[a-z0-9.-]+$/;
  const SCHEME_PATTERN = /^[a-z][a-z0-9+.-]*:\/\//i;
  // "mailto:", "javascript:" and the like: a scheme without "//". A bare
  // host with a port ("localhost:3000") is not one, since a digit follows.
  const OPAQUE_SCHEME_PATTERN = /^[a-z][a-z0-9+.-]*:(?![0-9])/i;
  const MAX_URL_LENGTH = 2048;
  const MAX_SITE_URLS = 64;
  const MAX_CANDIDATES = 10;
  const MAX_TITLE_LENGTH = 200;
  const MAX_USERNAME_LENGTH = 320;

  const URL_FIELD = 'URL';
  const EXTRA_URL_PREFIX = 'KP2A_URL';
  const MATCH_MODE_KEY = 'FSB_Match';
  const EXACT_MODE = 'exact';
  const HIDE_ENTRY_KEY = 'BrowserHideEntry';
  const SKIP_AUTO_SUBMIT_KEY = 'BrowserSkipAutoSubmit';

  // ---- Hosts --------------------------------------------------------------

  function normalizeHostname(value) {
    let host = String(value || '').trim().toLowerCase();
    if (host.startsWith('[') && host.endsWith(']')) return host; // IPv6 literal
    host = host.replace(/\.$/, '').replace(/^www\./, '');
    if (!host || host.length > 253 || !HOST_PATTERN.test(host)) return null;
    if (host.startsWith('.') || host.endsWith('.') || host.includes('..')) return null;
    return host;
  }

  function isIpHost(hostname) {
    const host = String(hostname || '');
    if (host.startsWith('[')) return true;
    return /^\d{1,3}(\.\d{1,3}){3}$/.test(host);
  }

  function isLocalNetworkHost(hostname) {
    const host = String(hostname || '');
    return LOCAL_NETWORK_SUFFIXES.some((suffix) => host === suffix || host.endsWith('.' + suffix));
  }

  /**
   * Scheme for a website saved without one (FSB's old vault kept hostnames
   * only). Routers, local-network names (nas.local, printer.lan,
   * router.home.arpa) and localhost are usually served over http, so they get
   * http and keep matching; public sites get https and are kept from
   * plain-http pages.
   */
  function defaultSchemeForHost(hostname) {
    const host = String(hostname || '');
    return isIpHost(host) || !host.includes('.') || isLocalNetworkHost(host) ? 'http:' : 'https:';
  }

  /**
   * True for a host under which unrelated parties each have their own name.
   * A bare local-network suffix (lan, home.arpa) counts, since every device
   * on the network sits under it; localhost does not, since all of its
   * subdomains are this machine (RFC 6761).
   */
  function isPublicSuffix(hostname) {
    const host = String(hostname || '');
    if (PUBLIC_SUFFIXES.has(host)) return true;
    return host !== 'localhost' && LOCAL_NETWORK_SUFFIXES.indexOf(host) >= 0;
  }

  /** Whether a website on this host may also fill pages on its subdomains. */
  function allowsSubdomains(hostname) {
    const host = String(hostname || '');
    if (!host || isIpHost(host) || isPublicSuffix(host)) return false;
    return host.split('.').length >= 2 || isLocalNetworkHost(host);
  }

  // ---- URLs ---------------------------------------------------------------

  function parseUrl(text) {
    try {
      return new URL(text);
    } catch (_error) {
      return null;
    }
  }

  /**
   * A URL or bare host as { hostname, port, protocol }, where protocol is
   * 'http:', 'https:', or null for a bare host such as "example.com". The
   * port is '' when it is the scheme's default, and a bare host's port is
   * read against the scheme defaultSchemeForHost gives it: "nas.local:80"
   * has none, "192.168.1.1:443" keeps 443. Returns null for anything that is
   * not an http(s) origin with a plausible host.
   */
  function parseHostTarget(input) {
    if (typeof input !== 'string') return null;
    const trimmed = input.trim();
    if (!trimmed || trimmed.length > MAX_URL_LENGTH) return null;
    const hasScheme = SCHEME_PATTERN.test(trimmed);
    if (!hasScheme && (OPAQUE_SCHEME_PATTERN.test(trimmed) || /^[^/?#]*@/.test(trimmed))) return null;
    // A bare host is parsed as https first, only to find its hostname.
    const url = parseUrl(hasScheme ? trimmed : 'https://' + trimmed);
    if (!url || (url.protocol !== 'https:' && url.protocol !== 'http:')) return null;
    const hostname = normalizeHostname(url.hostname);
    if (!hostname) return null;
    if (hasScheme) return { hostname, port: url.port || '', protocol: url.protocol };
    const scheme = defaultSchemeForHost(hostname);
    const again = scheme === url.protocol ? url : parseUrl(scheme + '//' + trimmed);
    if (!again || normalizeHostname(again.hostname) !== hostname) return null;
    return { hostname, port: again.port || '', protocol: null };
  }

  /** A website as matched: its scheme filled in from the host when missing. */
  function parseSite(input) {
    const target = parseHostTarget(input);
    if (!target) return null;
    return {
      hostname: target.hostname,
      port: target.port,
      protocol: target.protocol || defaultSchemeForHost(target.hostname),
    };
  }

  /** The page in a tab; null unless it is an http(s) URL. */
  function parsePageUrl(input) {
    const target = parseHostTarget(input);
    return target && target.protocol ? target : null;
  }

  /**
   * The URL value to store for a login saved from this page or host:
   * scheme, host without "www." and any port, such as "https://example.com"
   * or "http://nas.local:8080". A bare host takes defaultSchemeForHost.
   */
  function siteUrlFor(input) {
    const site = parseSite(input);
    if (!site) return null;
    return site.protocol + '//' + site.hostname + (site.port ? ':' + site.port : '');
  }

  // ---- Entry data ---------------------------------------------------------

  function textOf(value) {
    if (value && typeof value === 'object' && typeof value.getText === 'function') value = value.getText();
    return typeof value === 'string' ? value : '';
  }

  function isMapLike(value) {
    return !!value && typeof value.get === 'function' && typeof value.keys === 'function';
  }

  function fieldNames(fields) {
    if (!fields || typeof fields !== 'object') return [];
    return isMapLike(fields) ? Array.from(fields.keys()) : Object.keys(fields);
  }

  function fieldText(fields, name) {
    if (!fields || typeof fields !== 'object') return '';
    if (isMapLike(fields)) return textOf(fields.get(name)).trim();
    return Object.prototype.hasOwnProperty.call(fields, name) ? textOf(fields[name]).trim() : '';
  }

  function extraUrlOrder(a, b) {
    return a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);
  }

  /** URL, then the KP2A_URL* fields in order: every website the entry names. */
  function siteUrls(fields) {
    const names = [URL_FIELD].concat(
      fieldNames(fields)
        .filter((name) => typeof name === 'string' && name.startsWith(EXTRA_URL_PREFIX))
        .sort(extraUrlOrder),
    );
    const urls = [];
    for (const name of names) {
      const value = fieldText(fields, name);
      if (value && urls.indexOf(value) < 0) urls.push(value);
      if (urls.length >= MAX_SITE_URLS) break;
    }
    return urls;
  }

  /** The hosts (with any port) an entry's websites name, for display. */
  function siteHosts(fields) {
    const hosts = [];
    for (const url of siteUrls(fields)) {
      const site = parseHostTarget(url);
      if (!site) continue;
      const host = site.port ? site.hostname + ':' + site.port : site.hostname;
      if (hosts.indexOf(host) < 0) hosts.push(host);
    }
    return hosts;
  }

  function customDataValue(customData, key) {
    if (!customData || typeof customData !== 'object') return '';
    let item;
    if (isMapLike(customData)) item = customData.get(key);
    else if (Object.prototype.hasOwnProperty.call(customData, key)) item = customData[key];
    if (item && typeof item === 'object' && !(typeof item.getText === 'function')) item = item.value;
    return textOf(item).trim();
  }

  function flagIsTrue(customData, key) {
    return customDataValue(customData, key).toLowerCase() === 'true';
  }

  /** FSB_Match=exact: the entry fills its own hosts only, never subdomains. */
  function isExactOnly(customData) {
    return customDataValue(customData, MATCH_MODE_KEY).toLowerCase() === EXACT_MODE;
  }

  /** KeePassXC's BrowserHideEntry: kept out of agent lists and fills. */
  function isHiddenFromAgents(customData) {
    return flagIsTrue(customData, HIDE_ENTRY_KEY);
  }

  /** KeePassXC's BrowserSkipAutoSubmit: fill, but do not press submit. */
  function skipsAutoSubmit(customData) {
    return flagIsTrue(customData, SKIP_AUTO_SUBMIT_KEY);
  }

  /**
   * Whether an entry sits in the Recycle Bin, given the ids of the groups
   * that contain it (innermost first or last; order does not matter) and the
   * database's Recycle Bin group id.
   */
  function isInRecycleBin(groupIds, recycleBinId) {
    if (!recycleBinId || !groupIds || typeof groupIds.length !== 'number') return false;
    for (let i = 0; i < groupIds.length; i += 1) {
      if (groupIds[i] === recycleBinId) return true;
    }
    return false;
  }

  /** Agents may list and fill an entry unless it is binned or hidden. */
  function isAgentVisible(entry) {
    return !!entry && entry.inRecycleBin !== true && !isHiddenFromAgents(entry.customData);
  }

  // ---- Matching -----------------------------------------------------------

  function hostTier(siteHost, pageHost, exactOnly) {
    if (siteHost === pageHost) return MATCH.EXACT;
    if (exactOnly || isIpHost(siteHost) || isIpHost(pageHost) || !allowsSubdomains(siteHost)) return null;
    return pageHost.endsWith('.' + siteHost) ? MATCH.SUBDOMAIN : null;
  }

  // A page URL, or a target parsePageUrl returned (normalized again, so a
  // hand-built one cannot skip normalization).
  function asPage(page) {
    if (typeof page === 'string') return parsePageUrl(page);
    if (!page || typeof page !== 'object' || (page.protocol !== 'http:' && page.protocol !== 'https:')) return null;
    const hostname = normalizeHostname(page.hostname);
    let port = page.port === undefined || page.port === null ? '' : String(page.port);
    if (!hostname || !/^\d{0,5}$/.test(port)) return null;
    if (port === DEFAULT_PORTS[page.protocol]) port = '';
    return { hostname, port, protocol: page.protocol };
  }

  // The port a page is on, with its scheme's default filled in.
  function pagePort(target) {
    return target.port || DEFAULT_PORTS[target.protocol];
  }

  /**
   * How one website matches a page: 'exact', 'subdomain', 'needs_https'
   * (it would match, but it is saved for https and the page is http), or
   * null. options.exactOnly refuses subdomains, as FSB_Match=exact does.
   */
  function matchSite(siteUrl, page, options) {
    const site = parseSite(siteUrl);
    const target = asPage(page);
    if (!site || !target) return null;
    if (site.port ? site.port !== pagePort(target) : target.port !== '') return null;
    const tier = hostTier(site.hostname, target.hostname, !!(options && options.exactOnly));
    if (!tier) return null;
    if (site.protocol === 'https:' && target.protocol === 'http:') return MATCH.NEEDS_HTTPS;
    return tier;
  }

  /**
   * The best match across an entry's websites, as { tier, url }, or null.
   * A website that fills beats one that needs https.
   */
  function matchEntry(entry, page) {
    const target = asPage(page);
    if (!entry || !target) return null;
    const exactOnly = isExactOnly(entry.customData);
    let best = null;
    for (const url of siteUrls(entry.fields)) {
      const tier = matchSite(url, target, { exactOnly });
      if (tier && (!best || TIER_ORDER[tier] < TIER_ORDER[best.tier])) best = { tier, url };
      if (best && best.tier === MATCH.EXACT) break;
    }
    return best;
  }

  function modifiedTime(entry) {
    const value = entry && entry.modified;
    const time = value instanceof Date ? value.getTime() : Number(value);
    return Number.isFinite(time) ? time : 0;
  }

  function compareRanked(a, b) {
    return TIER_ORDER[a.tier] - TIER_ORDER[b.tier]
      || modifiedTime(b.entry) - modifiedTime(a.entry)
      || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  }

  function listOf(entries) {
    return Array.isArray(entries) ? entries : [];
  }

  // Attaches the entry so that only code which asks for it by name sees it:
  // JSON.stringify, object spread and structured cloning skip it.
  function withEntry(result, entry) {
    Object.defineProperty(result, 'entry', { value: entry, enumerable: false });
    return result;
  }

  /**
   * Every entry (from an array) that fills the page, best first, as
   * { id, tier, url } with the entry itself in a non-enumerable `entry`,
   * and whether any other entry was withheld only because the page is http.
   */
  function rankLogins(entries, page, options) {
    const target = asPage(page);
    const includeHidden = !!(options && options.includeHidden);
    const matches = [];
    let needsHttps = false;
    if (!target) return { matches, needsHttps };
    for (const entry of listOf(entries)) {
      if (!entry || (!includeHidden && !isAgentVisible(entry))) continue;
      const best = matchEntry(entry, target);
      if (!best) continue;
      if (best.tier === MATCH.NEEDS_HTTPS) needsHttps = true;
      else matches.push(withEntry({ id: String(entry.id), tier: best.tier, url: best.url }, entry));
    }
    matches.sort(compareRanked);
    return { matches, needsHttps };
  }

  function clip(text, max) {
    const value = typeof text === 'string' ? text : '';
    return value.length > max ? value.slice(0, max) : value;
  }

  /** What an agent may see of a login it has to choose: never a secret. */
  function describeCandidate(entry) {
    return {
      id: String(entry.id),
      title: clip(fieldText(entry.fields, 'Title'), MAX_TITLE_LENGTH),
      username: clip(fieldText(entry.fields, 'UserName'), MAX_USERNAME_LENGTH),
      group: clip(typeof entry.group === 'string' ? entry.group : '', MAX_TITLE_LENGTH),
    };
  }

  function failure(code, message, extra) {
    return Object.assign({ ok: false, code, message }, extra || {});
  }

  // The best match, with every match as { id, tier, url } beside it.
  function success(matches) {
    const best = matches[0];
    const summary = matches.map((match) => ({ id: match.id, tier: match.tier, url: match.url }));
    return withEntry({ ok: true, id: best.id, tier: best.tier, url: best.url, matches: summary }, best.entry);
  }

  /**
   * The login to fill on a page, from an array of entries.
   *   options.id             fill this entry, which must still match the page;
   *   options.requireUnique  without an id, refuse when several entries share
   *                          the best tier, returning them as candidates;
   *   options.includeHidden  also consider Recycle Bin and hidden entries.
   * Returns { ok: true, id, tier, url, matches } with the entry to fill in a
   * non-enumerable `entry` and matches as [{ id, tier, url }], or
   * { ok: false, code, message, host[, candidates] } with code one of
   * invalid_request, credential_not_found, credential_needs_https,
   * credential_domain_mismatch or multiple_credentials. Messages never name
   * the website a login is saved for, only the page.
   */
  function resolveLogin(entries, pageUrl, options) {
    const opts = options || {};
    const target = asPage(pageUrl);
    if (!target) return failure('invalid_request', 'An http or https page is required');
    const host = target.port ? target.hostname + ':' + target.port : target.hostname;
    const httpNote = target.protocol === 'http:'
      ? ' on this http:// page. Logins saved for https:// websites are never filled on http:// pages'
      : '';
    const requested = opts.id !== undefined && opts.id !== null && opts.id !== '' ? String(opts.id) : null;

    if (requested) {
      const pool = listOf(entries).filter((entry) => entry && String(entry.id) === requested);
      const { matches, needsHttps } = rankLogins(pool, target, opts);
      if (matches.length > 0) return success(matches);
      const visible = pool.some((entry) => opts.includeHidden || isAgentVisible(entry));
      if (!visible) return failure('credential_not_found', 'No saved login has that id', { host });
      if (needsHttps) {
        return failure('credential_needs_https',
          'That login is saved for https:// only, and FSB never fills it on this http:// page', { host });
      }
      return failure('credential_domain_mismatch', 'That login is not saved for ' + host + httpNote, { host });
    }

    const { matches, needsHttps } = rankLogins(entries, target, opts);
    if (matches.length === 0) {
      if (needsHttps) {
        return failure('credential_needs_https',
          'A saved login matches ' + host + ' but is saved for https:// only, and FSB never fills it on this http:// page',
          { host });
      }
      return failure('credential_not_found', 'No saved login matches ' + host + httpNote, { host });
    }
    const topTier = matches.filter((match) => match.tier === matches[0].tier);
    if (opts.requireUnique && topTier.length > 1) {
      return failure('multiple_credentials',
        'Several saved logins match ' + host + '. Pass credential_id to choose one.',
        { host, candidates: topTier.slice(0, MAX_CANDIDATES).map((match) => describeCandidate(match.entry)) });
    }
    return success(matches);
  }

  const api = Object.freeze({
    MATCH,
    PUBLIC_SUFFIXES: Object.freeze(Array.from(PUBLIC_SUFFIXES)),
    LOCAL_NETWORK_SUFFIXES,
    normalizeHostname,
    isIpHost,
    isLocalNetworkHost,
    defaultSchemeForHost,
    isPublicSuffix,
    allowsSubdomains,
    parseHostTarget,
    parsePageUrl,
    siteUrlFor,
    siteUrls,
    siteHosts,
    customDataValue,
    isExactOnly,
    isHiddenFromAgents,
    skipsAutoSubmit,
    isInRecycleBin,
    isAgentVisible,
    matchSite,
    matchEntry,
    rankLogins,
    describeCandidate,
    resolveLogin,
  });

  root.FsbVaultSiteMatch = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : self);
