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
const circleItem = objectWith(object, ['id', 'login', 'slug']);
const vercelObject = object + " && type(error) != 'object' && type(error) != 'array'";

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
    list_deploys: list,
    list_dns_records: list,
    list_dns_zones: list,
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
    list_workspace_members: bitbucketValues
  },
  circleci: {
    get_context: circleItem,
    get_current_user: circleItem,
    get_pipeline: circleItem,
    get_pipeline_config: item,
    get_workflow: circleItem
  },
  datadog: {
    get_dashboard: ddEither,
    get_downtime: ddData,
    get_host_info: ddOptional('host_list'),
    get_host_totals: ddEither,
    get_incident: ddData,
    get_metric_metadata: ddEither,
    get_monitor: ddEither,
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
    list_dashboards: ddOptional('dashboards'),
    list_host_tags: ddOptional('tags'),
    list_hosts: ddOptional('host_list'),
    list_incidents: ddData,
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
  vercel: {
    get_deployment: objectWith(vercelObject, ['uid', 'id', 'name', 'url']),
    get_project: objectWith(vercelObject, ['id', 'name']),
    list_domains: arrayField(vercelObject, 'domains'),
    list_teams: arrayField(vercelObject, 'teams')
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
    return Object.entries(operations).map(([action, contract]) => {
      const slug = app + '.' + action;
      return {
        app,
        slug,
        handler: handlers[slug],
        payloads: contract.payloads,
        options: {
          expectedShape: '(' + contract.predicate + ') || `null`',
          pagination: contract.pagination,
          tenantFamily: app === 'jira' || app === 'confluence' ? 'atlassian.net' : undefined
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
