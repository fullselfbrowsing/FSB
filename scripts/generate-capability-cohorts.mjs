#!/usr/bin/env node

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { compileReadCandidate } from './capability-recipe-compile.mjs';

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
        options: { expectedShape: '(' + contract.predicate + ') || `null`', pagination: contract.pagination }
      };
    });
  });
}

async function main(write) {
  if (write) mkdirSync(output, { recursive: true });
  for (const item of cohortCases()) {
    const { slug, status, recipe, reason } = await compileReadCandidate(item.slug, item.handler, item.options);
    if (status !== 'candidate') throw new Error(slug + ': ' + reason);
    const file = new URL(slug + '.json', output);
    const source = JSON.stringify(recipe, null, 2) + '\n';
    if (write) writeFileSync(file, source);
    else if (readFileSync(file, 'utf8') !== source) throw new Error(slug + ': regenerate the reviewed recipe');
  }
  console.log('Checked ' + cohortCases().length + ' reviewed read recipes.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(process.argv.includes('--write'));
}
