'use strict';

const fs = require('fs');
const path = require('path');
const { getQuerySuffix } = require('./accept-language');

// Pages name the bundles to load, so a page is checked against the server on
// every visit; the bundles themselves are what gets kept (static-cache-policy.js).
const PAGE_CACHE_CONTROL = 'no-cache, must-revalidate';

function splitLocaleFromPath(reqPath, localeSubpaths) {
  for (const sub of localeSubpaths) {
    if (reqPath === '/' + sub) {
      return { localeSubPath: sub, routeWithinLocale: '/' };
    }
    if (reqPath.startsWith('/' + sub + '/')) {
      return { localeSubPath: sub, routeWithinLocale: reqPath.slice(sub.length + 1) };
    }
  }
  return { localeSubPath: '', routeWithinLocale: reqPath };
}

function withoutTrailingSlash(routePath) {
  return routePath.length > 1 ? routePath.replace(/\/+$/, '') : routePath;
}

/**
 * Serve prerendered marketing pages and the dedicated Angular CSR shell.
 * Client-only pages must never receive the prerendered Home document: doing so
 * leaks Home metadata/content until Angular bootstraps and gives crawlers the
 * wrong response when JavaScript is unavailable.
 */
function createShowcaseRouteFallback(options) {
  const {
    staticPath,
    localeSubpaths,
    marketingRoutes,
    clientShellRoutes,
    noIndexClientRoutes,
  } = options;

  return function showcaseRouteFallback(req, res, next) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();

    const split = splitLocaleFromPath(req.path, localeSubpaths);
    const route = withoutTrailingSlash(split.routeWithinLocale);
    const isIndexFile = route.endsWith('/index.html');
    const canonicalRoute = isIndexFile ? route.slice(0, -'/index.html'.length) || '/' : route;
    const isMarketing = marketingRoutes.has(canonicalRoute);
    const isSpaShell = !isIndexFile && clientShellRoutes.has(canonicalRoute);

    if (!isMarketing && !isSpaShell) return next();
    const localePrefix = split.localeSubPath ? '/' + split.localeSubPath : '';
    const canonicalPath = canonicalRoute === '/' ? localePrefix || '/' : localePrefix + canonicalRoute;
    if (req.path !== canonicalPath) {
      return res.redirect(308, canonicalPath + getQuerySuffix(req));
    }

    if (!staticPath) {
      res.status(503).type('text/plain').send('Showcase build not found. Run `npm --prefix showcase/angular run build` first.');
      return;
    }

    if (isMarketing) {
      const routeDir = canonicalRoute === '/' ? '' : canonicalRoute;
      const candidate = path.join(staticPath, split.localeSubPath, routeDir, 'index.html');
      if (fs.existsSync(candidate)) {
        res.setHeader('Cache-Control', PAGE_CACHE_CONTROL);
        res.sendFile(candidate, { cacheControl: false });
        return;
      }
      next();
      return;
    }

    const shellCandidate = path.join(staticPath, split.localeSubPath, 'index.csr.html');
    if (!fs.existsSync(shellCandidate)) {
      res.status(503).type('text/plain').send('Showcase client shell not found. Rebuild the Angular showcase.');
      return;
    }
    if (noIndexClientRoutes.has(canonicalRoute)) {
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    }
    res.setHeader('Cache-Control', PAGE_CACHE_CONTROL);
    res.sendFile(shellCandidate, { cacheControl: false });
  };
}

module.exports = {
  createShowcaseRouteFallback,
  splitLocaleFromPath,
  withoutTrailingSlash,
};
