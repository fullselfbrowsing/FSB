#!/usr/bin/env node

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { compilePageReadCandidate, compileReadCandidate } from './capability-recipe-compile.mjs';

const require = createRequire(import.meta.url);
const output = new URL('../catalog/recipes/cohorts/', import.meta.url);

const array = 'type(@) == \'array\'';
const object = 'type(@) == \'object\' && type(error) != \'string\' && type(message) != \'string\'';
const envelope = object + ' && type(errors) != \'array\'';
const wikiEnvelope = envelope + ' && type(error) != \'object\' && type(error) != \'array\'';
const arrayFixture = [{ id: 'fixture-1', name: 'Fixture' }];
const objectFixture = { id: 'fixture-1', name: 'Fixture' };
const list = { predicate: array, payloads: [arrayFixture, []] };
const item = { predicate: object, payloads: [objectFixture] };
const isObject = 'type(@) == \'object\'';

function knownKeys(keys) {
  return '(' + keys.map(key => "contains(keys(@), '" + key + "')").join(' || ') + ')';
}

function arrayField(base, key) {
  return { predicate: base + " && type(" + key + ") == 'array'", payloads: [{ [key]: arrayFixture }, { [key]: [] }] };
}

function objectWith(base, keys, payload = objectFixture) {
  return { predicate: base + ' && ' + knownKeys(keys), payloads: [payload] };
}

const jiraObject = isObject + " && type(errorMessages) != 'array'"
  + " && (type(errors) != 'object' || length(keys(errors)) == `0`)";
const confluenceObject = isObject + " && type(error) != 'object' && type(message) != 'string'"
  + " && type(errors) != 'array' && type(errorMessages) != 'array'";
const confluenceResults = arrayField(confluenceObject, 'results');
const bitbucketObject = envelope + " && type != 'error' && !contains(keys(@), 'error')";
const bitbucketItem = objectWith(bitbucketObject, ['uuid', 'slug', 'name', 'id', 'hash', 'type']);
const bitbucketValues = arrayField(bitbucketObject, 'values');
const bitbucketWorkspaces = {
  responseShape: bitbucketValues.predicate + " && !contains(keys(@), '__proto__')"
    + " && length(values[?type(workspace) == 'object' && contains(keys(workspace), '__proto__')]) == `0`",
  extract: "merge(@, {values: map(&merge(workspace, {name: not_null(workspace.name, ''),"
    + " administrator: administrator == `true`}), values[?type(workspace) == 'object'])})",
  payloads: [
    { page: 1, size: 3, next: 'fixture-page-2', values: [
      { workspace: { uuid: 'fixture-1', name: 'First', slug: 'first' }, administrator: true },
      { workspace: { uuid: 'fixture-2', name: null }, administrator: 'true' },
      { workspace: null }, null
    ] },
    { values: [] }
  ]
};
const circleItem = objectWith(object, ['id', 'login', 'slug']);
const vercelObject = object + " && type(error) != 'object' && type(error) != 'array'";

const zendeskObject = envelope + " && type(detail) != 'object'";
const textField = field => "to_string(not_null(" + field + ", ''))";
const numberField = field => {
  const value = 'to_number(' + field + ')';
  return '(' + field + ' == `true` && `1` || (' + value + ' >= `-1.7976931348623157e308` && '
    + value + ' <= `1.7976931348623157e308` && ' + value + ') || `0`)';
};
const booleanField = field => field + ' == `true`';
const listValue = field => "(type(" + field + ") == 'array' && " + field + ' || `[]`)';
const textList = field => 'map(&' + textField('@') + ', ' + listValue(field) + ')';

function fieldMap(fields, source = '') {
  return '{' + Object.entries(fields).map(([name, field]) => {
    const [accessor, key = name] = Array.isArray(field) ? field : [field];
    return name + ': ' + accessor(source + key);
  }).join(', ') + '}';
}

const mapRows = (field, fields) => 'map(&(not_null(@, `{}`) | ' + fieldMap(fields) + '), ' + field + ')';
const defaultValue = (field, fallback) => '((' + field + ' == `0` || ' + field + ' == `false` || '
  + field + " == '' || " + field + ' == `null`) && [' + fallback + '] || [' + field + ']) | [0]';

const zendeskTimes = { created_at: textField, updated_at: textField };
const zendeskTicket = {
  id: numberField, subject: textField, description: textField, status: textField, priority: textField, type: textField,
  requester_id: numberField, submitter_id: numberField, assignee_id: numberField, group_id: numberField,
  organization_id: numberField, tags: textList, ...zendeskTimes, due_at: textField, url: textField
};
const zendeskUser = {
  id: numberField, name: textField, email: textField, role: textField, active: booleanField,
  phone: textField, organization_id: numberField, ...zendeskTimes
};
const zendeskOrganization = {
  id: numberField, name: textField, domain_names: textList, details: textField, notes: textField,
  tags: textList, ...zendeskTimes
};
const zendeskGroup = { id: numberField, name: textField, description: textField, default: booleanField, ...zendeskTimes };
const zendeskView = { id: numberField, title: textField, active: booleanField, description: textField, ...zendeskTimes };
const zendeskComment = {
  id: numberField, body: textField, author_id: numberField, public: field => field + ' != `false`', created_at: textField
};
const zendeskResult = {
  id: numberField, result_type: textField, subject: field => textField(defaultValue(field, 'name')),
  status: textField, ...zendeskTimes
};

function zendeskItem(key, fields, row) {
  return {
    responseShape: zendeskObject + " && type(" + key + ") == 'object'",
    extract: '{' + key + ': ' + fieldMap(fields, key + '.') + '}',
    payloads: [{ [key]: { ...row, extra_vendor_field: 'excluded' } }, { [key]: {} }]
  };
}

function zendeskList(key, fields, row, count = true) {
  return {
    responseShape: arrayField(zendeskObject, key).predicate,
    extract: '{' + key + ': ' + mapRows(key, fields)
      + (count ? ', count: ' + numberField('count') : '') + '}',
    payloads: [{ [key]: [{ ...row, extra_vendor_field: 'excluded' }, {}, null], count: '3' }, { [key]: [] }]
  };
}

const ticketFixture = { id: '21', subject: 'Fixture ticket', requester_id: 9, tags: ['fixture', null] };
const userFixture = { id: 43, name: 'Fixture user', active: true, organization_id: '2' };
const organizationFixture = { id: 2, name: 'Fixture team', domain_names: ['example.test'], tags: [] };

const webflowObject = envelope + ' && success != `false`';
const webflowId = [textField, '_id'];
const webflowCreated = [textField, 'createdOn'];
const webflowUpdated = [textField, 'lastUpdated'];
const webflowTwoFactor = [booleanField, 'twoFactorEnabled'];
const webflowProfile = {
  id: webflowId, email: textField, first_name: [textField, 'firstName'], last_name: [textField, 'lastName'], username: textField
};
const webflowWorkspace = {
  id: webflowId, name: textField, slug: textField, role: textField,
  site_count: [numberField, 'siteCount'], used_seats: [numberField, 'usedSeats'],
  total_seats: [numberField, 'totalSeats'], created_on: webflowCreated
};
const webflowSite = {
  id: webflowId, name: textField, short_name: [textField, 'shortName'], archived: booleanField,
  created_on: webflowCreated, last_updated: webflowUpdated, last_published: [textField, 'lastPublished'],
  preview_url: [textField, 'previewUrl'], workspace_id: [textField, 'workspace']
};
const webflowPage = {
  id: webflowId, title: textField, slug: textField, type: textField, archived: booleanField,
  draft: booleanField, created_on: webflowCreated, last_updated: webflowUpdated
};
const webflowSubdomain = { id: webflowId, name: textField, stage: textField, has_valid_ssl: [booleanField, 'hasValidSSL'] };
const webflowRow = { _id: 'fixture-1', name: 'Fixture', internal_field: 'excluded' };

function webflowList(key, fields, row = webflowRow) {
  return {
    responseShape: arrayField(webflowObject, key).predicate,
    extract: '{' + key + ': ' + mapRows(key, fields) + '}',
    payloads: [{ [key]: [row, {}, null] }, { [key]: [] }]
  };
}

const webflowPermissions = {
  responseShape: webflowObject, extract: '{permissions: @}',
  payloads: [{ canEdit: true, canPublish: false }, {}]
};

const posthogObject = envelope + " && type(detail) != 'string'";
const redditObject = envelope + " && type(error) != 'object' && type(error) != 'array'";
const redditListing = redditObject + " && type(data.children) == 'array'";
const redditText = field => textField(defaultValue(field, "''"));
const redditBoolean = field => '!contains(`[null, false, 0, ""]`, ' + field + ')';
const redditSubreddit = {
  display_name: redditText, title: redditText, public_description: redditText, description: redditText,
  subscribers: numberField, active_user_count: numberField, created_utc: numberField,
  over18: redditBoolean, url: redditText, subreddit_type: redditText
};

function redditPage(key, fields, row) {
  return {
    responseShape: redditListing,
    extract: '{' + key + ': map(&(data | ' + fieldMap(fields) + '), data.children[?'
      + redditBoolean('data') + ']), after: data.after}',
    payloads: [{ data: { children: [{ data: row }, { data: {} }, { data: null }, null], after: 'fixture+2/=' } },
      { data: { children: [], after: null } }],
    pagination: { param: 'after', next: 'data.after' },
    emptyAsMissing: ['after']
  };
}

const redditSubscriptions = redditPage('subreddits', redditSubreddit,
  { display_name: 'fixture', subscribers: 7, over18: false, internal_field: 'excluded' });

const ddObject = isObject + " && type(error) != 'string' && type(errors) != 'array'";
const ddEither = { predicate: '(' + ddObject + ' || ' + array + ')', payloads: [objectFixture, arrayFixture, []] };
const ddData = ddOptional('data', true);

function ddOptional(key, allowObject = false) {
  const arrayType = "type(" + key + ") == 'array'";
  const objectType = allowObject ? " || type(" + key + ") == 'object'" : '';
  const payloads = [{ [key]: arrayFixture }, { [key]: [] }, {}];
  if (allowObject) payloads.push({ [key]: objectFixture });
  return { predicate: ddObject + ' && (!' + knownKeys([key]) + ' || ' + arrayType + objectType + ')', payloads };
}
const asanaList = {
  predicate: envelope + ' && type(data) == \'array\'',
  payloads: [{ data: [{ gid: '101', name: 'Fixture' }], next_page: { offset: 'fixture/cursor+2' } }, { data: [], next_page: null }]
};
const asanaItem = {
  predicate: envelope + ' && type(data) == \'object\'',
  payloads: [{ data: { gid: '101', name: 'Fixture' } }]
};
const wikiParsed = { predicate: wikiEnvelope + ' && contains(keys(@), \'parse\')', payloads: [{ parse: { text: '<p>Fixture</p>' } }] };
const wikiPages = {
  predicate: wikiEnvelope + ' && type(query.pages[0]) == \'object\' && '
    + '(query.pages[0].missing == `null` || query.pages[0].missing == `false`'
    + ' || query.pages[0].missing == `0` || query.pages[0].missing == \'\')',
  payloads: [{ query: { pages: [{ pageid: 1, title: 'Fixture' }] } }]
};

function wikiList(key) {
  return {
    predicate: wikiEnvelope + ' && type(query.' + key + ') == \'array\'',
    payloads: [{ query: { [key]: arrayFixture } }, { query: { [key]: [] } }]
  };
}

const groups = {
  netlify: {
    get_account: item,
    get_deploy: item,
    get_dns_zone: item,
    get_member: item,
    get_site: item,
    list_accounts: list,
    list_audit_events: list,
    list_build_hooks: list,
    list_builds: list,
    list_deploy_keys: list,
    list_deploys: list,
    list_dns_records: list,
    list_dns_zones: list,
    list_form_submissions: list,
    list_forms: list,
    list_hooks: list,
    list_members: list,
    list_sites: list
  },
  asana: {
    get_current_user: asanaItem,
    get_project: asanaItem,
    get_stories_for_task: asanaList,
    get_subtasks: asanaList,
    get_task: asanaItem,
    get_tasks_for_project: asanaList,
    get_tasks_for_section: asanaList,
    get_user: asanaItem,
    list_projects: { ...asanaList, pagination: { param: 'offset', next: 'next_page.offset' } },
    list_sections: asanaList,
    list_tags: asanaList,
    list_teams: asanaList,
    list_workspaces: asanaList,
    search_tasks: asanaList
  },
  gitlab: {
    get_file_content: objectWith(object, ['file_path', 'content'], { file_path: 'docs/README.md', content: 'Zml4dHVyZQ==' }),
    get_merge_request: { predicate: object + ' && (contains(keys(@), \'id\') || contains(keys(@), \'iid\'))', payloads: [objectFixture] },
    get_project: { predicate: object + ' && (contains(keys(@), \'id\') || contains(keys(@), \'iid\'))', payloads: [objectFixture] },
    list_branches: list,
    list_commits: list,
    list_issues: list,
    list_notes: list,
    list_pipeline_jobs: list,
    list_pipelines: list,
    search_projects: list
  },
  jira: {
    get_issue: {
      predicate: jiraObject + ' && ' + knownKeys(['id', 'key']) + " && type(fields) == 'object'",
      payloads: [{ key: 'FIXTURE-1', fields: { summary: 'Fixture issue' } }]
    },
    get_myself: objectWith(jiraObject, ['accountId', 'displayName'], { accountId: 'fixture-user' }),
    get_project: objectWith(jiraObject, ['id', 'key', 'name']),
    get_transitions: arrayField(jiraObject, 'transitions'),
    list_boards: arrayField(jiraObject, 'values'),
    list_comments: arrayField(jiraObject, 'comments'),
    list_issue_types: list,
    list_projects: arrayField(jiraObject, 'values'),
    list_sprints: arrayField(jiraObject, 'values'),
    search_users: list
  },
  confluence: {
    get_space: objectWith(confluenceObject, ['id', 'key', 'name']),
    list_comments: confluenceResults,
    list_inline_comments: confluenceResults,
    list_labels: confluenceResults,
    list_page_attachments: confluenceResults,
    list_page_versions: confluenceResults,
    list_spaces: confluenceResults,
    search: confluenceResults
  },
  bitbucket: {
    get_commit: bitbucketItem,
    get_pipeline: bitbucketItem,
    get_pull_request: bitbucketItem,
    get_repository: bitbucketItem,
    get_user_profile: bitbucketItem,
    list_branches: bitbucketValues,
    list_commits: bitbucketValues,
    list_pipeline_steps: bitbucketValues,
    list_pipelines: bitbucketValues,
    list_pr_comments: bitbucketValues,
    list_pull_requests: bitbucketValues,
    list_repositories: bitbucketValues,
    list_tags: bitbucketValues,
    list_workspace_members: bitbucketValues,
    list_workspaces: bitbucketWorkspaces
  },
  circleci: {
    get_context: circleItem,
    get_current_user: circleItem,
    get_pipeline: circleItem,
    get_pipeline_config: item,
    get_workflow: circleItem
  },
  datadog: {
    get_current_user: ddData,
    get_dashboard: ddEither,
    get_downtime: ddData,
    get_host_info: ddOptional('host_list'),
    get_host_totals: ddEither,
    get_incident: ddData,
    get_metric_metadata: ddEither,
    get_monitor: ddEither,
    get_monitor_groups: ddEither,
    get_notebook: ddData,
    get_org_config: ddEither,
    get_permissions: ddData,
    get_service_definition: ddData,
    get_slo: ddData,
    get_slo_history: ddData,
    get_synthetics_results: ddOptional('results'),
    get_synthetics_test: ddEither,
    get_usage_summary: ddEither,
    get_user: ddData,
    list_api_keys: ddData,
    list_dashboards: ddOptional('dashboards'),
    list_host_tags: ddOptional('tags'),
    list_hosts: ddOptional('host_list'),
    list_incidents: ddData,
    list_monitor_downtimes: ddEither,
    list_monitors: list,
    list_notebooks: ddData,
    list_services: ddData,
    list_slo_corrections: ddData,
    list_slos: ddData,
    list_synthetics_tests: ddOptional('tests'),
    list_teams: ddData,
    list_users: ddData,
    query_metrics: ddOptional('series'),
    search_monitors: ddOptional('monitors', true),
    search_notebooks: ddData,
    search_slos: ddData
  },
  posthog: {
    get_current_user: { predicate: posthogObject, payloads: [{ id: 20, first_name: 'Fixture' }] }
  },
  reddit: {
    list_subscriptions: redditSubscriptions,
    read_inbox: redditPage('messages', {
      id: redditText, name: redditText, author: redditText, subject: redditText, body: redditText, dest: redditText,
      created_utc: numberField, was_comment: redditBoolean, new: redditBoolean
    }, { id: '7', author: 'fixture', body: 'Fixture message', new: true }),
    search_subreddits: redditSubscriptions
  },
  sentry: {
    list_organizations: {
      responseShape: array,
      extract: '{organizations: ' + mapRows('@', {
        id: textField, name: textField, slug: textField, date_created: [textField, 'dateCreated'],
        status: field => textField(defaultValue(field + '.id', "(type(status) == 'object' && '[object Object]' || status)"))
      }) + '}',
      payloads: [[{ id: 17, name: 'Fixture', slug: 'fixture', status: { id: 'active', name: 'Active' } },
        { status: 'active' }, {}, null], []],
      emptyAsMissing: ['cursor']
    }
  },
  vercel: {
    get_deployment: objectWith(vercelObject, ['uid', 'id', 'name', 'url']),
    get_project: objectWith(vercelObject, ['id', 'name']),
    list_domains: arrayField(vercelObject, 'domains'),
    list_teams: arrayField(vercelObject, 'teams')
  },
  webflow: {
    get_current_user: {
      responseShape: webflowObject + ' && ' + knownKeys(['_id', 'email', 'username']),
      extract: '{user: ' + fieldMap({
        ...webflowProfile, verified: booleanField, created_on: webflowCreated, plan: textField, two_factor_enabled: webflowTwoFactor
      }) + '}',
      payloads: [{ ...webflowRow, email: 'person@example.test', twoFactorEnabled: true }, { username: 'fixture' }]
    },
    get_site: {
      responseShape: webflowObject + " && type(site) == 'object'",
      extract: '{site: ' + fieldMap({
        ...webflowSite, timezone: textField, ssl_hosting: [booleanField, 'sslHosting'],
        form_submissions: [numberField, 'formSubmissions'], style_count: [numberField, 'styleCount'], asset_size: [numberField, 'assetSize']
      }, 'site.') + '}',
      payloads: [{ site: { ...webflowRow, shortName: 'fixture', formSubmissions: 7 } }, { site: {} }]
    },
    get_site_domains: {
      responseShape: arrayField(webflowObject, 'domains').predicate + " && type(subdomain) == 'object'",
      extract: '{domains: ' + mapRows('domains', { ...webflowSubdomain, created_on: webflowCreated })
        + ', subdomain: ' + fieldMap(webflowSubdomain, 'subdomain.') + '}',
      payloads: [{ domains: [{ ...webflowRow, hasValidSSL: true }], subdomain: webflowRow }, { domains: [], subdomain: {} }]
    },
    get_site_hosting: {
      responseShape: arrayField(webflowObject, 'pages').predicate,
      extract: '{pages: ' + mapRows('pages', webflowPage) + ', redirects: ' + mapRows(listValue('redirects'), {
        from: textField, to: textField, status_code: [field => numberField('(' + defaultValue(field, '`301`') + ')'), 'statusCode']
      }) + '}',
      payloads: [{ pages: [webflowRow], redirects: [{ from: '/old', to: '/new', statusCode: 302 }, { statusCode: 0 }] }, { pages: [] }]
    },
    get_site_pages: {
      responseShape: array,
      extract: '{pages: ' + mapRows('@', webflowPage) + '}',
      payloads: [[{ ...webflowRow, title: 'Fixture page', archived: true }, {}, null], []]
    },
    get_site_permissions: webflowPermissions,
    get_workspace: {
      responseShape: webflowObject + " && type(workspace) == 'object'",
      extract: '{workspace: ' + fieldMap(webflowWorkspace, 'workspace.') + '}',
      payloads: [{ workspace: { ...webflowRow, usedSeats: '3', totalSeats: 5 } }, { workspace: {} }]
    },
    get_workspace_permissions: webflowPermissions,
    list_folders: webflowList('folders', {
      id: webflowId, name: textField, site_ids: [textList, 'sites'], created_on: webflowCreated
    }, { ...webflowRow, sites: ['site-1', 'site-2'] }),
    list_site_forms: webflowList('forms', { id: webflowId, name: textField, slug: textField, submission_count: [numberField, 'count'] },
      { ...webflowRow, count: 2 }),
    list_sites: {
      responseShape: arrayField(webflowObject, 'sites').predicate,
      extract: fieldMap({
        sites: () => mapRows('sites', webflowSite),
        total_count: [numberField, 'totalCount'], total_pages: [numberField, 'totalPages'],
        page: field => numberField('(' + defaultValue(field, '`1`') + ')')
      }, 'paginationMetadata.'),
      payloads: [{ sites: [webflowRow], paginationMetadata: { totalCount: 3, totalPages: 2, page: 2 } }, { sites: [] }]
    },
    list_workspace_members: {
      responseShape: arrayField(webflowObject, 'members').predicate + " && type(invites) == 'array'",
      extract: '{members: ' + mapRows('members', {
        ...webflowProfile, workspace_role: [textField, 'roles.workspace'], site_role: [textField, 'roles.site'],
        two_factor_enabled: webflowTwoFactor, last_login: [numberField, 'lastLogin']
      }) + ', invites: ' + mapRows('invites', { id: webflowId, email: textField, status: textField, workspace_role: [textField, 'role'] }) + '}',
      payloads: [{ members: [{ ...webflowRow, roles: { workspace: 'admin', site: 'editor' } }],
        invites: [{ _id: 'fixture-invite', email: 'member@example.test', role: 'member' }] }, { members: [], invites: [] }]
    },
    list_workspaces: webflowList('workspaces', webflowWorkspace, { ...webflowRow, siteCount: 3, usedSeats: '2' })
  },
  zendesk: {
    get_current_user: zendeskItem('user', zendeskUser, userFixture),
    get_organization: zendeskItem('organization', zendeskOrganization, organizationFixture),
    get_ticket: zendeskItem('ticket', zendeskTicket, ticketFixture),
    get_user: zendeskItem('user', zendeskUser, userFixture),
    get_view_tickets: zendeskList('tickets', zendeskTicket, ticketFixture),
    list_groups: zendeskList('groups', zendeskGroup, { id: 42, name: 'Fixture group', default: true }),
    list_organizations: zendeskList('organizations', zendeskOrganization, organizationFixture),
    list_tags: zendeskList('tags', { name: textField, count: numberField }, { name: 'fixture', count: 8 }, false),
    list_ticket_comments: zendeskList('comments', zendeskComment, { id: 20, author_id: 43, body: 'Fixture comment', public: false }, false),
    list_tickets: { ...zendeskList('tickets', zendeskTicket, ticketFixture), emptyAsMissing: ['sort_by'] },
    list_users: zendeskList('users', zendeskUser, userFixture),
    list_views: zendeskList('views', zendeskView, { id: 99, title: 'Fixture view', active: true }),
    search: {
      ...zendeskList('results', zendeskResult, { id: 43, name: 'Fixture user', subject: '', result_type: 'user' }),
      emptyAsMissing: ['sort_by']
    }
  },
  wikipedia: {
    compare_revisions: { predicate: wikiEnvelope + ' && contains(keys(@), \'compare\')', payloads: [{ compare: { fromrevid: 1, torevid: 2 } }] },
    get_article: wikiPages,
    get_article_categories: wikiPages,
    get_article_languages: wikiPages,
    get_article_links: wikiPages,
    get_backlinks: wikiList('backlinks'),
    get_category_members: wikiList('categorymembers'),
    get_random_articles: wikiList('random'),
    get_recent_changes: wikiList('recentchanges'),
    get_revisions: wikiPages,
    get_section_content: wikiParsed,
    get_user_contributions: wikiList('usercontribs'),
    opensearch: {
      predicate: array + ' && length(@) >= `4` && type([1]) == \'array\' && type([3]) == \'array\'',
      payloads: [['Example', ['Example'], [''], ['https://en.wikipedia.org/wiki/Example']]]
    },
    search_articles: wikiList('search')
  }
};

export function cohortCases() {
  return Object.entries(groups).flatMap(([app, operations]) => {
    const handlers = require('../catalog/handlers/' + app + '.js');
    const tenantFamily = { jira: 'atlassian.net', confluence: 'atlassian.net', sentry: 'sentry.io', zendesk: 'zendesk.com' }[app];
    return Object.entries(operations).map(([action, contract]) => {
      const slug = app + '.' + action;
      return {
        app,
        slug,
        handler: handlers[slug],
        payloads: contract.payloads,
        options: {
          expectedShape: contract.predicate ? '(' + contract.predicate + ') || `null`' : undefined,
          responseShape: contract.responseShape,
          emptyAsMissing: contract.emptyAsMissing,
          extract: contract.extract,
          pagination: contract.pagination,
          tenantFamily
        }
      };
    });
  });
}

export function pageReadCohortCases() {
  const apps = {
    airbnb: ['get_listing_from_page', 'get_search_results'],
    azure: null,
    clickhouse: null,
    cockroachdb: null,
    gcal: null,
    gcloud: null,
    glama: null,
    gmaps: ['get_current_view', 'get_directions_info'],
    minimax: ['get_current_user'],
    steam: ['get_current_user'],
    supabase: null,
    telegram: null,
    twitch: null,
    whatsapp: null
  };
  return Object.entries(apps).flatMap(([app, actions]) => Object.entries(require('../catalog/handlers/' + app + '.js'))
    .filter(([slug, handler]) => handler.sideEffectClass === 'read' && (!actions || actions.includes(slug.slice(app.length + 1))))
    .map(([slug, handler]) => ({ slug, handler })));
}

function writeOrCheck(slug, recipe, write) {
  const file = new URL(slug + '.json', output);
  const source = JSON.stringify(recipe, null, 2) + '\n';
  if (write) writeFileSync(file, source);
  else if (readFileSync(file, 'utf8') !== source) throw new Error(slug + ': regenerate the reviewed recipe');
}

async function main(write) {
  if (write) mkdirSync(output, { recursive: true });
  const requests = cohortCases();
  const pageReads = pageReadCohortCases();
  for (const item of requests) {
    const { slug, status, recipe, reason } = await compileReadCandidate(item.slug, item.handler, item.options);
    if (status !== 'candidate') throw new Error(slug + ': ' + reason);
    writeOrCheck(slug, recipe, write);
  }
  for (const item of pageReads) {
    const { slug, status, recipe, reason } = await compilePageReadCandidate(item.slug, item.handler);
    if (status !== 'candidate') throw new Error(slug + ': ' + reason);
    writeOrCheck(slug, recipe, write);
  }
  console.log('Checked ' + (requests.length + pageReads.length) + ' reviewed read recipes.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(process.argv.includes('--write'));
}
