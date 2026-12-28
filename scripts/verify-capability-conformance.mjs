import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { readRecipeMigration } from './capability-readiness-metadata.mjs';
import { readDescriptorOverrides, verifyDescriptorOverrides } from './lib/capability-catalog-overrides.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const boundReads = require('../extension/utils/capability-bound-read.js');
const readJson = path => JSON.parse(readFileSync(path, 'utf8'));

function loadJsonDirectory(path) {
  return readdirSync(path, { withFileTypes: true }).flatMap(entry => {
    const target = join(path, entry.name);
    if (entry.isDirectory() && entry.name !== '_fixtures') return loadJsonDirectory(target);
    if (entry.isFile() && entry.name.endsWith('.json')) return [readJson(target)];
    return [];
  });
}

export function verifyRecipeContracts(recipes, descriptors, manifest, spec) {
  if (spec?.schemaVersion !== 1 || !spec.sources || !spec.contracts) {
    return ['Recipe vendor contracts must use schema version 1.'];
  }
  const failures = [];
  const reads = new Set(descriptors.filter(row => row.sideEffectClass === 'read').map(row => row.slug));
  const bySlug = new Map();
  for (const recipe of recipes) {
    if (bySlug.has(recipe.id)) failures.push(recipe.id + ': duplicate bundled recipe ID');
    bySlug.set(recipe.id, recipe);
  }
  const operations = new Set(manifest.cohorts.flatMap(cohort => cohort.operations));
  for (const slug of operations) {
    const recipe = bySlug.get(slug);
    const contract = Object.hasOwn(spec.contracts, slug) ? spec.contracts[slug] : null;
    const evidence = contract && Object.hasOwn(spec.sources, contract.source) ? spec.sources[contract.source] : null;
    if (!reads.has(slug) || recipe?.schemaVersion !== 3 || !contract || !evidence) {
      failures.push(slug + ': migration needs a bundled v3 recipe, read descriptor and reviewed contract');
      continue;
    }
    const pinnedSpec = evidence.kind === 'openapi' && /^https:\/\//.test(evidence.url)
      && /^[a-f0-9]{64}$/.test(evidence.sha256) && typeof evidence.reviewedSnapshot === 'string'
      && Array.isArray(contract.specPaths) && contract.specPaths.length > 0;
    const reviewedException = evidence.kind === 'reviewed-handler'
      && /^catalog\/handlers\/[a-z0-9_-]+\.js$/.test(evidence.path) && typeof evidence.note === 'string' && evidence.note.trim();
    if (!pinnedSpec && !reviewedException) failures.push(slug + ': vendor source or reviewed exception is incomplete');
    if (recipe.origin !== contract.origin || recipe.method !== contract.method || recipe.endpoint !== contract.endpoint
      || recipe.tenantFamily !== contract.tenantFamily) {
      failures.push(slug + ': origin, tenant, method or endpoint differs from the reviewed route');
    }
    if (!isDeepStrictEqual(recipe.pageRead, contract.pageRead) || (recipe.pageRead
      && (!reviewedException || recipe.id !== recipe.pageRead.namespace + '.' + recipe.pageRead.action
        || recipe.method !== 'GET' || recipe.authStrategy !== 'none' || recipe.request))) {
      failures.push(slug + ': page read differs from the reviewed action');
    }
    const boundHandler = recipe.pageRead && reviewedException && require('../' + evidence.path)[slug];
    if (boundHandler?.boundRead) {
      if (recipe.origin !== boundHandler.origin || recipe.endpoint !== '/' || !isDeepStrictEqual(recipe.params, boundHandler.params)) {
        failures.push(slug + ': bound read differs from its reviewed handler');
      }
      for (const problem of boundReads.contractProblems(boundHandler)) failures.push(slug + ': ' + problem);
    }
    if (slug === 'steam.get_app_reviews') {
      const handler = evidence.path === 'catalog/handlers/steam.js' && require('../' + evidence.path)[slug];
      if (!handler?.publicReviews || recipe.origin !== handler.origin || recipe.endpoint !== '/'
          || !isDeepStrictEqual(recipe.params, handler.params) || recipe.authStrategy !== 'none'
          || recipe.pageRead?.namespace !== 'steam' || recipe.pageRead.action !== 'get_app_reviews') {
        failures.push(slug + ': reviews must use the reviewed anonymous read');
      }
    }
    const atlasProfile = recipe.responseDecoder === 'mongodb-current-user'
      && slug === 'mongodb.get_current_user' && recipe.origin === 'https://cloud.mongodb.com';
    const tiktokDecoder = recipe.responseDecoder === 'tiktok-profile-html';
    const tiktokProfile = tiktokDecoder && slug === 'tiktok.get_user_profile'
      && recipe.origin === 'https://www.tiktok.com' && recipe.endpoint === '/@{{username}}'
      && recipe.authStrategy === 'same-origin-cookie' && !recipe.tenantFamily && !recipe.sessionContext
      && Object.keys(recipe.request || {}).every(key => ['query', 'header'].includes(key))
      && Object.keys(recipe.request?.query || {}).length === 0;
    const lucidHost = recipe.request?.lucidHost;
    const lucidRead = reviewedException && slug.startsWith('lucid.') && recipe.origin === 'https://lucid.app'
      && recipe.method === 'GET' && recipe.authStrategy === 'same-origin-cookie'
      && ['users.lucid.app', 'documents.lucid.app', 'userdocslist.lucid.app'].includes(lucidHost);
    const yelpRead = recipe.responseDecoder === 'yelp-read' && reviewedException
      && evidence.path === 'catalog/handlers/yelp.js' && slug.startsWith('yelp.') && recipe.origin === 'https://www.yelp.com'
      && recipe.authStrategy === 'same-origin-cookie';
    const instacartRead = slug.startsWith('instacart.') && recipe.origin === 'https://www.instacart.com'
      && evidence.path === 'catalog/handlers/instacart.js' && recipe.endpoint === '/graphql'
      && isDeepStrictEqual(recipe.request?.header, {
        Accept: 'application/json', 'Content-Type': 'application/json', 'x-client-identifier': 'web'
      })
      && recipe.request?.query?.variables === '{{variables}}'
      && /^[A-Za-z_][A-Za-z0-9_]*$/.test(contract.fixedQuery?.operationName || '')
      && /^\{"persistedQuery":\{"version":1,"sha256Hash":"[a-f0-9]{64}"\}\}$/.test(contract.fixedQuery?.extensions || '');
    const storefrontRead = reviewedException && recipe.responseDecoder === 'storefront-get'
      && ((slug.startsWith('ebay.') && recipe.origin === 'https://www.ebay.com' && evidence.path === 'catalog/handlers/ebay.js')
        || (slug.startsWith('fiverr.') && recipe.origin === 'https://www.fiverr.com' && evidence.path === 'catalog/handlers/fiverr.js')
        || instacartRead
        || (slug === 'amazon.get_product' && recipe.origin === 'https://www.amazon.com'
          && recipe.endpoint === '/dp/{{product_id}}' && evidence.path === 'catalog/handlers/amazon.js')
        || (slug === 'amazon.list_orders' && recipe.origin === 'https://www.amazon.com'
          && recipe.endpoint === '/gp/your-account/order-history' && evidence.path === 'catalog/handlers/amazon.js')
        || (slug === 'amazon.search_products' && recipe.origin === 'https://www.amazon.com'
          && recipe.endpoint === '/s' && evidence.path === 'catalog/handlers/amazon.js')
        || (slug === 'walmart.search_products' && recipe.origin === 'https://www.walmart.com'
          && recipe.endpoint === '/search' && evidence.path === 'catalog/handlers/walmart.js'))
      && recipe.authStrategy === 'same-origin-cookie'
      && ['text/html', 'application/json'].includes(contract.accept)
      && recipe.maxBytes === contract.maxBytes
      && isDeepStrictEqual(recipe.emptyAsMissing, contract.emptyAsMissing);
    const app = slug.split('.')[0];
    const documentPath = `catalog/handlers/${app}.js`;
    const reviewedDocument = recipe.responseDecoder === 'reviewed-document';
    const documentHandler = reviewedDocument && reviewedException && evidence.path === documentPath
      && (['booking', 'gmaps', 'stackoverflow', 'ticketmaster'].includes(app) || slug === 'gitlab.get_job_log')
      && require('../' + documentPath)[slug];
    const htmlContract = documentHandler?.htmlContract;
    const documentRead = documentHandler?.documentRead || htmlContract;
    const stackOverflowQuestion = ['stackoverflow.get_question', 'stackoverflow.get_question_answers'].includes(slug);
    const documentAuth = htmlContract?.authStrategy ?? 'same-origin-cookie';
    if (reviewedDocument && (!documentRead || documentHandler.sideEffectClass !== 'read'
      || recipe.origin !== documentHandler.origin || recipe.endpoint !== documentRead.endpoint
      || recipe.authStrategy !== documentAuth
      || (stackOverflowQuestion ? documentAuth !== 'none' || contract.authStrategy !== 'none'
        || recipe.endpoint !== '/questions/{{question_id}}' || typeof htmlContract?.matchesFinalUrl !== 'function'
        || !isDeepStrictEqual(contract.queryKeys, slug === 'stackoverflow.get_question' ? [] : ['answertab', 'page'])
        : documentAuth !== 'same-origin-cookie')
      || ['tenantFamily', 'sessionContext', 'dashboardRead', 'pageRead', 'extract', 'responseShape', 'expectedShape',
        'pagination', 'maxBytes', 'timeoutMs'].some(key => Object.hasOwn(recipe, key))
      || !isDeepStrictEqual(recipe.emptyAsMissing, htmlContract?.emptyAsMissing)
      || !isDeepStrictEqual(recipe.params, documentHandler.params)
      || !isDeepStrictEqual(recipe.request, {
        ...(htmlContract ? { query: {} } : {}), header: { Accept: documentRead.accept }
      })
      || (htmlContract ? contract.accept !== htmlContract.accept : !isDeepStrictEqual(contract.queryKeys, documentRead.queryKeys)))) {
      failures.push(slug + ': document request differs from the reviewed binding');
    }
    const retoolPage = reviewedException && recipe.responseDecoder === 'retool-page'
      && evidence.path === 'catalog/handlers/retool.js' && recipe.origin === 'https://retool.com'
      && recipe.tenantFamily === 'retool.com' && recipe.authStrategy === 'same-origin-cookie'
      && recipe.request?.csrf === 'retool-cookie'
      && (slug === 'retool.get_app_docs' && recipe.endpoint === '/api/pages/uuids/{{page_uuid}}/documentation'
        || slug === 'retool.list_components' && recipe.endpoint === '/api/pages/uuids/{{page_uuid}}'
        || ['retool.get_resource', 'retool.list_resources'].includes(slug) && recipe.endpoint === '/api/resources');
    const vercelRead = recipe.responseDecoder === 'vercel-web';
    if (vercelRead) {
      const handler = evidence.path === 'catalog/handlers/vercel.js' && require('../' + evidence.path)[slug];
      const response = handler?.responseContract;
      if (!reviewedException || response?.kind !== recipe.responseDecoder || response.endpoint !== recipe.endpoint
          || recipe.origin !== handler.origin || recipe.authStrategy !== 'same-origin-cookie'
          || !isDeepStrictEqual(recipe.params, handler.params) || !isDeepStrictEqual(recipe.request, {
            query: response.query, header: { Accept: 'application/json' }
          })) {
        failures.push(slug + ': Vercel request differs from the reviewed metadata binding');
      }
    }
    const decoderAccept = reviewedDocument ? documentRead?.accept
      : storefrontRead ? contract.accept
      : retoolPage && slug === 'retool.get_app_docs' ? 'text/plain,application/json'
      : atlasProfile ? 'text/html,application/xhtml+xml'
      : recipe.responseDecoder === 'lucid-role' && lucidRead && slug === 'lucid.get_document_role'
        ? 'text/html,application/json,text/plain,*/*'
      : ['facebook-marketplace-html', 'hackernews-html'].includes(recipe.responseDecoder)
        || tiktokProfile || (yelpRead && slug !== 'yelp.autocomplete') ? 'text/html'
      : recipe.responseDecoder === 'steam-store' && slug.startsWith('steam.')
        && recipe.origin === 'https://store.steampowered.com' ? 'application/json, text/plain, */*'
      : recipe.responseDecoder === 'webflow-dashboard'
        ? slug.startsWith('webflow.') && recipe.origin === 'https://webflow.com' ? 'application/json' : null
      : recipe.responseDecoder === 'datadog-web'
        ? slug.startsWith('datadog.') && recipe.origin === 'https://app.datadoghq.com' ? 'application/json' : null
      : recipe.responseDecoder === 'starbucks-html' ? 'text/html,application/json' : 'application/json';
    const orchestraRead = reviewedException && recipe.responseDecoder === 'starbucks-orchestra'
      && slug.startsWith('starbucks.') && recipe.origin === 'https://www.starbucks.com'
      && recipe.method === 'POST' && recipe.endpoint === '/apiproxy/v1/orchestra/' + contract.orchestra?.operationId;
    const coinbaseRead = reviewedException && evidence.path === 'catalog/handlers/coinbase.js'
      && recipe.responseDecoder === 'coinbase-graphql' && slug.startsWith('coinbase.')
      && recipe.origin === 'https://www.coinbase.com' && recipe.method === 'POST' && recipe.endpoint === '/graphql/query'
      && recipe.authStrategy === 'same-origin-cookie' && isDeepStrictEqual(recipe.request?.header, contract.header);
    if (slug === 'coinbase.compare_asset_prices') {
      const comparison = coinbaseRead && require('../' + evidence.path)[slug]?.responseContract;
      if (typeof comparison?.bindVariables !== 'function' || !comparison.matches(recipe)) {
        failures.push(slug + ': price comparison differs from the fixed reviewed query and variable binding');
      }
    }
    const bitbucketSearch = reviewedException && recipe.responseDecoder === 'bitbucket-code-search'
      && evidence.path === 'catalog/handlers/bitbucket.js' && slug === 'bitbucket.search_code'
      && recipe.origin === 'https://bitbucket.org' && recipe.endpoint === '/!api/2.0/workspaces/{{workspace}}/codesearch'
      && recipe.method === 'POST' && recipe.authStrategy === 'same-origin-cookie' && !recipe.tenantFamily
      && isDeepStrictEqual(recipe.emptyAsMissing, ['request_id', 'next_cursor'])
      && Object.keys(recipe.request || {}).length === 1
      && isDeepStrictEqual(recipe.request?.header, { Accept: 'application/json', 'Content-Type': 'application/json' });
    const pinterestRead = recipe.responseDecoder === 'pinterest-resource';
    const pandaOlo = recipe.responseDecoder === 'pandaexpress-olo';
    if (pandaOlo && (!slug.startsWith('pandaexpress.') || evidence.path !== 'catalog/handlers/pandaexpress.js'
      || recipe.origin !== 'https://www.pandaexpress.com' || recipe.authStrategy !== 'none'
      || recipe.authStrategy !== contract.authStrategy || recipe.tenantFamily || recipe.sessionContext
      || !isDeepStrictEqual(recipe.emptyAsMissing, contract.emptyAsMissing)
      || contract.alternateEndpoint !== (slug === 'pandaexpress.get_restaurant' ? '/restaurants/byref/{{ext_ref}}' : undefined))) {
      failures.push(slug + ': read differs from the reviewed Panda Express transport');
    }
    const dominosRead = reviewedException && recipe.responseDecoder === 'dominos-graphql'
      && evidence.path === 'catalog/handlers/dominos.js' && slug.startsWith('dominos.')
      && recipe.origin === 'https://www.dominos.com' && recipe.endpoint === '/api/web-bff/graphql'
      && recipe.method === 'POST' && recipe.authStrategy === 'same-origin-cookie'
      && Object.keys(recipe.request || {}).length === 2
      && isDeepStrictEqual(recipe.request?.header, { Accept: 'application/json', 'Content-Type': 'application/json' });
    const mediumRead = reviewedException && recipe.responseDecoder === 'medium-viewer'
      && evidence.path === 'catalog/handlers/medium.js' && slug.startsWith('medium.')
      && require('../' + evidence.path)[slug]?.viewerRead?.matches(recipe)
      && isDeepStrictEqual(JSON.parse(globalThis.FsbMediumViewerContext.spec().body), [evidence.viewerLookup]);
    const redditRead = recipe.responseDecoder === 'reddit-json';
    if (redditRead && (!reviewedException || !slug.startsWith('reddit.') || evidence.path !== 'catalog/handlers/reddit.js'
      || recipe.origin !== 'https://www.reddit.com' || recipe.authStrategy !== 'same-origin-cookie'
      || !isDeepStrictEqual(recipe.request, { header: { Accept: 'application/json' } }))) {
      failures.push(slug + ': read differs from the reviewed Reddit transport');
    }
    const airbnbRead = recipe.responseDecoder === 'airbnb-persisted';
    const pinnedAirbnbRead = slug.startsWith('airbnb.') && recipe.origin === 'https://www.airbnb.com'
      && isDeepStrictEqual(recipe.request, {}) && recipe.authStrategy === 'same-origin-cookie'
      && evidence.path === 'catalog/handlers/airbnb.js' && /^\/api\/v3\/[A-Za-z][A-Za-z0-9]+\/[0-9a-f]{64}$/.test(recipe.endpoint);
    if ((tiktokDecoder && !tiktokProfile) || recipe.responseDecoder !== contract.responseDecoder || (recipe.responseDecoder
      && (!reviewedException || (recipe.responseDecoder === 'retool-page' && !retoolPage)
        || (recipe.responseDecoder === 'bitbucket-code-search' && !bitbucketSearch)
        || (recipe.responseDecoder === 'storefront-get' && !storefrontRead)
        || (recipe.responseDecoder === 'yelp-read' && !yelpRead)
        || (recipe.responseDecoder === 'medium-viewer' && !mediumRead)
        || (recipe.method !== 'GET' && !orchestraRead && !bitbucketSearch && !dominosRead && !coinbaseRead && !mediumRead)
        || (pinterestRead
          ? recipe.origin !== 'https://www.pinterest.com' || !recipe.request?.pinterestResource
          : airbnbRead ? !pinnedAirbnbRead : recipe.request?.header?.Accept !== decoderAccept)))) {
      failures.push(slug + ': read differs from the reviewed decoder');
    }
    if (recipe.responseDecoder === 'airtable-json') {
      const endpoint = slug === 'airtable.get_record_activity'
        ? '/v0.3/row/{{record_id}}/readRowActivitiesAndComments' : '/v0.3/application/{{base_id}}/read';
      if (evidence.path !== 'catalog/handlers/airtable.js' || !slug.startsWith('airtable.')
          || recipe.origin !== 'https://airtable.com' || recipe.endpoint !== endpoint || recipe.method !== 'GET'
          || recipe.authStrategy !== 'same-origin-cookie'
          || !isDeepStrictEqual(contract.queryKeys, ['stringifiedObjectParams', 'requestId'])
          || !isDeepStrictEqual(recipe.request, { header: { Accept: 'application/json' } })) {
        failures.push(slug + ': Airtable read differs from the reviewed base and record transport');
      }
    }
    const tumblrRead = recipe.dashboardRead === 'tumblr';
    const calendlyRead = recipe.dashboardRead === 'calendly';
    const ynabRead = recipe.dashboardRead === 'ynab';
    const dashboardEvidence = tumblrRead
      ? reviewedException && recipe.origin === 'https://www.tumblr.com' && recipe.endpoint.startsWith('/api/v2/')
      : calendlyRead ? reviewedException && evidence.path === 'catalog/handlers/calendly.js'
        && recipe.origin === 'https://calendly.com' && recipe.endpoint.startsWith('/api/')
      : ynabRead ? reviewedException && recipe.origin === 'https://app.ynab.com' && slug === 'ynab.get_current_user'
        && recipe.endpoint === '/api/v2/user' && Object.keys(recipe.request?.query || {}).length === 0
      : pinnedSpec;
    const dashboardAccept = ynabRead ? 'application/json, text/javascript, */*; q=0.01'
      : tumblrRead ? 'application/json;format=camelcase' : 'application/json';
    if (recipe.dashboardRead !== contract.dashboardRead || (recipe.dashboardRead
      && (!dashboardEvidence || !slug.startsWith(recipe.dashboardRead + '.') || recipe.method !== 'GET'
        || recipe.authStrategy !== 'same-origin-cookie' || (!calendlyRead && !recipe.responseShape)
        || !isDeepStrictEqual(recipe.request?.header, { Accept: dashboardAccept })))) {
      failures.push(slug + ': dashboard read differs from the reviewed transport');
    }
    const atlasContext = /^mongodb-(?:project|organization)$/.test(recipe.sessionContext)
      && slug.startsWith('mongodb.') && recipe.origin === 'https://cloud.mongodb.com'
      && reviewedException && recipe.endpoint.split('/').includes('{{context_id}}');
    const posthogContext = pinnedSpec && recipe.origin === 'https://us.posthog.com' && recipe.endpoint.includes('/{{context_id}}/');
    const lucidContext = lucidRead && /^lucid-(?:account|user)$/.test(recipe.sessionContext)
      && (recipe.endpoint.split('/').includes('{{context_id}}') || recipe.request.query?.userId === '{{context_id}}');
    const amplitudeContext = recipe.sessionContext === 'amplitude-organization' && reviewedException
      && recipe.id.startsWith('amplitude.') && recipe.origin === 'https://app.amplitude.com'
      && recipe.endpoint === '/t/graphql/org/{{context_id}}' && recipe.method === 'POST'
      && recipe.request?.query?.q === recipe.request?.graphql?.operationName;
    if (recipe.sessionContext !== contract.sessionContext || (recipe.sessionContext
      && (recipe.authStrategy !== 'same-origin-cookie' || !(amplitudeContext || mediumRead || (recipe.method === 'GET'
        && (posthogContext || atlasContext || lucidContext)))))) {
      failures.push(slug + ': session lookup differs from the reviewed contract');
    }
    const request = recipe.request || {};
    const storageRead = request.storageRead;
    const hack2hireRead = storageRead === 'hack2hire' && reviewedException && recipe.origin === 'https://www.hack2hire.com'
      && recipe.authStrategy === 'none' && recipe.endpoint.startsWith('/algro/v1/') && contract.targetOrigin === 'https://api.hack2hire.com';
    const todoistRead = storageRead === 'todoist' && pinnedSpec && recipe.origin === 'https://app.todoist.com'
      && recipe.authStrategy === 'same-origin-cookie' && recipe.endpoint.startsWith('/api/v1/')
      && contract.targetOrigin === recipe.origin
      && isDeepStrictEqual(contract.specPaths, [recipe.endpoint.replace(/\{\{([A-Za-z_][A-Za-z0-9_]*)\}\}/g, '{$1}')]);
    if (storageRead !== contract.storageRead || (storageRead
      && ((!hack2hireRead && !todoistRead) || recipe.method !== 'GET' || recipe.authStrategy !== contract.authStrategy
        || !recipe.id.startsWith(storageRead + '.') || request.header?.Accept !== 'application/json'))) {
      failures.push(slug + ': storage read differs from the reviewed transport');
    }
    if ((Object.hasOwn(request.header || {}, 'x-client-identifier') && (!instacartRead || !storefrontRead))
      || request.header?.['x-spiferack'] !== contract.spiferack
      || request.npmPackageName !== contract.npmPackageName
      || request.redditPath !== contract.redditPath
      || request.wikipediaRest !== contract.wikipediaRest
      || (request.wikipediaRest && (!reviewedException || recipe.authStrategy !== contract.authStrategy
        || recipe.extract !== '@' || !recipe.responseShape
        || !isDeepStrictEqual(recipe.emptyAsMissing, contract.emptyAsMissing)))
      || request.circleciProjectSlug !== contract.circleciProjectSlug
      || request.circleciPipelineMine !== contract.circleciPipelineMine
      || request.publicAppView !== contract.publicAppView
      || request.lucidHost !== contract.lucidHost || (request.lucidHost && !lucidRead)
      || !isDeepStrictEqual(request.pinterestResource, contract.pinterestResource)
      || !isDeepStrictEqual(request.repeatQuery, contract.repeatQuery)
      || !isDeepStrictEqual(request.omitEmptyQuery, contract.omitEmptyQuery)
      || request.csrf !== contract.csrf
      || (contract.contentType && request.header?.['Content-Type'] !== contract.contentType)) {
      failures.push(slug + ': request header or parameter encoding differs from the reviewed contract');
    }
    if (request.gitlabUserProfile !== contract.gitlabUserProfile || (request.gitlabUserProfile
      && (!reviewedException || evidence.path !== 'catalog/handlers/gitlab.js' || slug !== 'gitlab.get_user_profile'
        || recipe.origin !== 'https://gitlab.com' || recipe.endpoint !== '/api/v4/user' || recipe.method !== 'GET'
        || recipe.authStrategy !== 'same-origin-cookie' || recipe.tenantFamily || recipe.sessionContext
        || !isDeepStrictEqual(request.header, { Accept: 'application/json' })
        || !isDeepStrictEqual(request.query, { username: '{{username?}}' })
        || !isDeepStrictEqual(recipe.emptyAsMissing, ['username'])))) {
      failures.push(slug + ': GitLab user profile variants differ from the reviewed read');
    }
    if (request.datadogCurrentDowntimes !== contract.datadogCurrentDowntimes
      || (request.datadogCurrentDowntimes && (!reviewedException || evidence.path !== 'catalog/handlers/datadog.js'
        || slug !== 'datadog.list_downtimes' || recipe.origin !== 'https://app.datadoghq.com'
        || recipe.endpoint !== '/api/v2/downtime' || recipe.method !== 'GET' || recipe.authStrategy !== 'same-origin-cookie'
        || recipe.tenantFamily || recipe.sessionContext || !isDeepStrictEqual(request.header, { Accept: 'application/json' })
        || !isDeepStrictEqual(request.query, {
          'page[limit]': '{{page_limit}}', 'page[offset]': '{{page_offset}}', current_only: '{{current_only?}}'
        })))) {
      failures.push(slug + ': Datadog downtime filters differ from the reviewed read');
    }
    const confluenceRoute = request.confluenceRoute;
    if (confluenceRoute !== contract.confluenceRoute || (confluenceRoute
      && (!pinnedSpec || !slug.startsWith('confluence.') || recipe.tenantFamily !== 'atlassian.net'
        || recipe.method !== 'GET' || recipe.authStrategy !== 'same-origin-cookie'
        || !isDeepStrictEqual(request.header, { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' })))) {
      failures.push(slug + ': Confluence variants differ from the reviewed tenant read');
    }
    const query = request.query || {};
    if (request.circleciPipelineMine && (!pinnedSpec || slug !== 'circleci.list_pipelines'
      || recipe.origin !== 'https://app.circleci.com' || recipe.method !== 'GET'
      || recipe.authStrategy !== 'same-origin-cookie' || !request.circleciProjectSlug
      || !isDeepStrictEqual(contract.specPaths, ['/project/{project-slug}/pipeline', '/project/{project-slug}/pipeline/mine'])
      || !isDeepStrictEqual(query, { branch: '{{branch?}}', 'page-token': '{{page_token?}}' }))) {
      failures.push(slug + ': mine route differs from the reviewed pipeline contract');
    }
    const exceptions = Object.entries(contract.queryExceptions || {});
    if (exceptions.some(([key, reason]) => !Object.hasOwn(query, key) || typeof reason !== 'string' || !/https:\/\/\S+/.test(reason))) {
      failures.push(slug + ': query exceptions need a used parameter and a documented reason');
    }
    if (!Array.isArray(contract.queryKeys) || Object.keys(query).some(key => !contract.queryKeys.includes(key)
      && !Object.hasOwn(contract.queryExceptions || {}, key))
      || (contract.requiredQuery || []).some(key => !Object.hasOwn(query, key))) {
      failures.push(slug + ': query names differ from the reviewed contract');
    }
    if (Object.entries(contract.fixedQuery || {}).some(([key, value]) => !isDeepStrictEqual(query[key], value))) {
      failures.push(slug + ': a fixed query selector changed');
    }
    if (Object.entries(contract.pathEnums || {}).some(([name, values]) => {
      const actual = recipe.params?.properties?.[name]?.enum;
      return !Array.isArray(actual) || !isDeepStrictEqual([...actual].sort(), [...values].sort());
    })) {
      failures.push(slug + ': dynamic endpoint values differ from the reviewed vendor paths');
    }
    const linear = request.linearGraphql !== undefined;
    if (Object.hasOwn(request, 'body') || (linear
      ? recipe.method !== 'POST' || !reviewedException || slug.split('.')[0] !== 'linear'
        || evidence.path !== 'catalog/handlers/linear.js' || !/^https:\/\//.test(evidence.schema?.url)
        || !/^[a-f0-9]{64}$/.test(evidence.schema?.sha256)
        || recipe.origin !== 'https://linear.app' || recipe.endpoint !== '/graphql'
        || recipe.authStrategy !== 'same-origin-cookie' || Object.keys(request).length !== 2
        || !isDeepStrictEqual(request.header, { Accept: 'application/json', 'Content-Type': 'application/json' })
        || !isDeepStrictEqual(request.linearGraphql, contract.linearGraphql)
      : contract.linearGraphql !== undefined || (recipe.method === 'POST'
      ? bitbucketSearch ? false
        : orchestraRead ? !isDeepStrictEqual(request.orchestra, contract.orchestra) || Object.hasOwn(request, 'graphql')
        : !contract.graphql || !isDeepStrictEqual(request.graphql, contract.graphql) || Object.hasOwn(request, 'orchestra')
      : recipe.method !== 'GET' || Object.hasOwn(request, 'graphql') || Object.hasOwn(request, 'orchestra')))) {
      failures.push(slug + ': the request body is outside the reviewed read contract');
    }
  }
  for (const slug of Object.keys(spec.contracts)) {
    if (!operations.has(slug)) failures.push(slug + ': vendor contract has no migration operation');
  }
  return failures;
}

export function checkCatalogConformance(repository = root) {
  const descriptors = loadJsonDirectory(join(repository, 'catalog/descriptors'));
  const recipes = loadJsonDirectory(join(repository, 'catalog/recipes'));
  const manifest = readRecipeMigration(repository);
  const spec = readJson(join(repository, 'catalog/recipe-vendor-contracts.json'));
  const overrides = readDescriptorOverrides(repository);
  const failures = [
    ...verifyRecipeContracts(recipes, descriptors, manifest, spec),
    ...verifyDescriptorOverrides(descriptors, overrides)
  ];
  for (const evidence of Object.values(spec.sources || {})) {
    if (evidence.kind === 'reviewed-handler' && !existsSync(join(repository, evidence.path))) {
      failures.push('Reviewed handler source is missing: ' + evidence.path);
    }
  }
  return { failures, contracts: Object.keys(spec.contracts || {}).length, overrides: Object.keys(overrides).length };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const result = checkCatalogConformance();
  for (const failure of result.failures) console.error(failure);
  if (result.failures.length) process.exitCode = 1;
  else console.log('Capability conformance passed for ' + result.contracts + ' contracts and ' + result.overrides + ' descriptor overrides.');
}
