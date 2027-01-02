#!/usr/bin/env node

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import {
  compileAirbnbReadCandidate, compileBitbucketCodeSearchCandidate, compileDocumentReadCandidate, compileGraphqlReadCandidate, compileHtmlReadCandidate, compileLinearReadCandidate, compilePageReadCandidate,
  compilePandaExpressRestaurantCandidate, compilePinterestReadCandidate, compileReadCandidate, compileRedditReadCandidate,
  compileStarbucksOrchestraCandidate,
  compileStorefrontReadCandidate, compileYelpReadCandidate
} from './capability-recipe-compile.mjs';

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
const terraformItem = { predicate: envelope + " && type(data) == 'object'", payloads: [{ data: objectFixture }] };
const terraformList = arrayField(envelope, 'data');
const retoolObject = envelope + " && type(error) != 'object' && type(statusCode) != 'number'";
const retoolItem = { predicate: retoolObject, payloads: [objectFixture] };

function retoolObjectField(key) {
  return { predicate: retoolObject + " && type(" + key + ") == 'object'", payloads: [{ [key]: objectFixture }] };
}

function retoolArrays(...keys) {
  return {
    predicate: retoolObject + ' && (' + keys.map(key => "type(" + key + ") == 'array'").join(' || ') + ')',
    payloads: keys.flatMap(key => [{ [key]: arrayFixture }, { [key]: [] }])
  };
}

function retoolOptionalArrays(...keys) {
  return {
    predicate: retoolObject + keys.map(key => " && (!contains(keys(@), '" + key + "') || type(" + key + ") == 'array')").join(''),
    payloads: [{}, ...keys.map(key => ({ [key]: arrayFixture }))]
  };
}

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
const circleItems = arrayField(object, 'items');
const bskyObject = envelope + " && type(error) != 'object' && type(error) != 'array'";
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

const npmObject = envelope + " && type(error) != 'object' && type(error) != 'array'";
const npmPackage = {
  predicate: npmObject + " && (type(packageVersion) == 'object' || type(capsule) == 'object'"
    + " || type(packument) == 'object' || " + knownKeys(['readme', 'downloads', 'dependents']) + ')',
  payloads: [{ packageVersion: { name: '@fixture/pkg', version: '1.0.0' } }, { downloads: 0 }],
  npmPackageName: 'name'
};
const npmProfile = {
  predicate: npmObject + " && (type(scope) == 'object' || type(packages) == 'object' || type(orgs) == 'object')",
  payloads: [{ scope: { name: 'fixture' }, packages: { objects: [] } }]
};

const figmaEnvelope = "(type(@) == 'array' || (type(@) == 'object' && error != `true`"
  + " && type(message) != 'string' && type(errors) != 'array' && success != `false`))";
const figmaMeta = "((type(@) == 'object' && contains(keys(@), 'meta') && [meta] || [@]) | [0])";
const figmaError = { error: true, message: 'Invalid fixture response' };
const rawField = field => field;

function figmaRows(key, fields, row, fromArray = false) {
  return {
    responseShape: figmaEnvelope,
    extract: figmaMeta + ' | (not_null(@, `{}`) | {' + key + ': '
      + mapRows(listValue(fromArray ? '@' : key), fields) + '})',
    payloads: fromArray ? [{ meta: [row, null] }, [row], { meta: null }] : [
      { meta: { [key]: [row, null] } }, { [key]: [] }, { meta: null }
    ],
    invalidPayload: figmaError
  };
}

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
const redditUser = {
  name: redditText, id: redditText, total_karma: numberField, link_karma: numberField, comment_karma: numberField,
  created_utc: numberField, is_gold: redditBoolean, is_mod: redditBoolean,
  description: [redditText, 'subreddit.public_description']
};

function redditThing(key, fields, identifyingFields, payloads, redditPath) {
  const identifying = identifyingFields.map(field => redditText('data.' + field) + " != ''").join(' || ');
  return {
    responseShape: redditObject + " && type(data) == 'object' && (" + identifying + ')',
    extract: '{' + key + ': ' + fieldMap(fields, 'data.') + '}',
    payloads: payloads.map(data => ({ data })),
    redditPath
  };
}

const redditProfileRows = [
  { id: 'fixture-id', name: 'fixture-user', total_karma: '25', subreddit: { public_description: 'Fixture profile' } },
  { name: 'fixture-user', is_mod: true }, { id: 'fixture-id' }
];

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

// Carta's Django API reports a failure with a REST framework `detail` message.
const cartaObject = envelope + " && type(detail) != 'string'";
// Carta profile fields keep an explicit null and read a missing value as ''.
const cartaNullableText = field => "(contains(keys(@), '" + field + "') && " + field + ' == `null` && `[null]` || ['
  + textField(field) + ']) | [0]';
const cartaError = { detail: 'Fixture not found.' };

const groups = {
  bsky: {
    get_author_feed: arrayField(bskyObject, 'feed'),
    get_feed: arrayField(bskyObject, 'feed'),
    get_followers: arrayField(bskyObject, 'followers'),
    get_follows: arrayField(bskyObject, 'follows'),
    get_list_feed: arrayField(bskyObject, 'feed'),
    get_post_thread: {
      predicate: bskyObject + " && (type(thread) == 'object' || type(thread) == 'array')",
      payloads: [{ thread: { post: objectFixture } }]
    },
    get_posts: { ...arrayField(bskyObject, 'posts'), repeatQuery: ['uris'] },
    get_user_profile: {
      predicate: bskyObject + " && (type(did) == 'string' || type(handle) == 'string')",
      payloads: [{ did: 'did:plc:fixture-user', handle: 'fixture.example' }]
    },
    get_user_profiles: { ...arrayField(bskyObject, 'profiles'), repeatQuery: ['actors'] },
    search_users: arrayField(bskyObject, 'actors'),
    search_users_typeahead: arrayField(bskyObject, 'actors')
  },
  retool: {
    get_app_docs: {
      responseDecoder: 'retool-page',
      payloads: [{ documentation: 'Fixture documentation' }]
    },
    list_components: {
      responseDecoder: 'retool-page',
      payloads: [{ page: { data: { appState: '{}' } } }]
    },
    get_resource: {
      responseDecoder: 'retool-page',
      payloads: [{ resources: [{ id: 1, displayName: 'Fixture database' }] }]
    },
    get_app: retoolObjectField('page'),
    get_app_state: {
      predicate: retoolObject + " && type(page.data.appState) == 'string'",
      payloads: [{ page: { data: { appState: '[]' } } }]
    },
    get_current_user: retoolObjectField('user'),
    get_organization: retoolObjectField('org'),
    get_source_control_settings: retoolObjectField('settings'),
    get_workflow: { ...retoolItem, emptyAsMissing: ['branch_name'] },
    get_workflow_releases: list,
    get_workflow_run: retoolItem,
    get_workflow_run_count: retoolObjectField('workflowRunsCountByWorkflow'),
    get_workflow_run_log: retoolOptionalArrays('logs'),
    get_workflows_config: retoolItem,
    list_agents: retoolArrays('agents'),
    list_app_tags: retoolArrays('tags'),
    list_apps: retoolArrays('pages', 'folders'),
    list_branches: retoolArrays('branches'),
    list_environments: retoolArrays('environments'),
    list_experiments: retoolItem,
    list_grids: list,
    list_page_names: retoolArrays('pageNames'),
    list_page_saves: retoolArrays('saves'),
    list_playground_queries: retoolArrays('userQueries', 'orgQueries'),
    list_resources: {
      responseDecoder: 'retool-page',
      payloads: [{ resources: [{ id: 1, displayName: 'Fixture database' }] }]
    },
    list_user_spaces: retoolArrays('userSpaces'),
    list_workflow_triggers: retoolOptionalArrays('deployedTriggers', 'latestSavedTriggers'),
    list_workflows: retoolArrays('workflowsMetadata', 'workflowFolders')
  },
  terraform: {
    get_apply: terraformItem,
    get_current_state_version: terraformItem,
    get_current_user: terraformItem,
    get_organization: terraformItem,
    get_plan: terraformItem,
    get_project: terraformItem,
    get_run: terraformItem,
    get_team: terraformItem,
    get_variable_set: terraformItem,
    get_workspace: terraformItem,
    list_organization_members: terraformList,
    list_organizations: terraformList,
    list_projects: terraformList,
    list_runs: terraformList,
    list_team_access: terraformList,
    list_teams: terraformList,
    list_variable_sets: terraformList,
    list_workspace_variables: terraformList,
    list_workspaces: terraformList
  },
  carta: {
    check_favourite: {
      responseShape: cartaObject + " && contains(keys(@), 'isFavourite')",
      extract: '{is_favourite: ' + booleanField('isFavourite') + '}',
      payloads: [{ favouriteId: 'fixture-favourite', isFavourite: true, userId: 7 }, { isFavourite: false }, { isFavourite: null }],
      invalidPayload: cartaError
    },
    get_company_profile: {
      responseShape: cartaObject,
      extract: '{profile: ' + fieldMap({
        legal_name: textField, date_of_incorporation: cartaNullableText, address: cartaNullableText,
        ceo: cartaNullableText, website: cartaNullableText, description: cartaNullableText
      }) + '}',
      payloads: [
        { legal_name: 'Fixture Labs, Inc.', date_of_incorporation: '2020-01-02', address: '100 Fixture St, Example City',
          ceo: 'Fixture Person', website: 'https://example.test', description: 'Fixture company', tax_id: 'fixture-unreturned' },
        { legal_name: null, date_of_incorporation: null, address: null, ceo: null, website: null, description: null },
        {}
      ],
      invalidPayload: cartaError
    },
    get_inbox_count: {
      responseShape: cartaObject + " && contains(keys(@), 'value')",
      extract: '{unread_count: ' + numberField('value') + '}',
      payloads: [{ value: 3 }, { value: '4' }, { value: 0 }, { value: null }],
      invalidPayload: cartaError
    },
    get_tasks: {
      responseShape: arrayField(cartaObject, 'tasks').predicate,
      extract: '{result: {count: ' + numberField('count') + ', tasks: tasks}}',
      payloads: [{ count: 3, tasks: [{ id: 'fixture-task', type: 'sign_document', title: 'Fixture task' }, {}] },
        { count: '1', tasks: [{ id: 'fixture-task-2' }] }, { tasks: [] }],
      invalidPayload: cartaError
    },
    list_accounts: {
      responseShape: arrayField(cartaObject, 'accounts').predicate,
      extract: '{accounts: ' + mapRows('accounts', {
        name: textField, id: textField, account_type: [textField, 'accountType'], is_favorite: [booleanField, 'isFavorite']
      }) + '}',
      payloads: [{ accounts: [
        { name: 'Fixture portfolio', id: 123, accountType: 'individual_portfolio', isFavorite: true, url: '/fixture-unreturned' },
        { name: 'Fixture company', id: 'fixture-org', accountType: 'organization', isFavorite: 'true' }, {}, null
      ] }, { accounts: [] }],
      invalidPayload: cartaError
    }
  },
  claude: {
    list_organizations: {
      responseShape: array,
      extract: '{organizations: ' + mapRows('@', {
        uuid: textField, name: textField, billing_type: rawField,
        capabilities: textList, rate_limit_tier: textField, created_at: textField
      }) + '}',
      payloads: [[{ uuid: 'fixture-org', name: 'Fixture', capabilities: ['chat'], ignored: true }, null], []]
    }
  },
  figma: {
    get_file: {
      responseShape: figmaEnvelope,
      extract: figmaMeta + ' | (not_null(@, `{}`) | {file: ' + fieldMap({
        key: textField, name: textField, description: rawField,
        editor_type: field => textField(defaultValue(field, "'design'")),
        team_id: textField, folder_id: textField, creator_id: textField, created_at: textField, updated_at: textField,
        thumbnail_url: rawField, url: field => textField(defaultValue(field, 'edit_url')), link_access: textField, trashed_at: rawField
      }) + '})',
      payloads: [{ meta: { key: 'file-1', name: 'Fixture', edit_url: 'https://www.figma.com/design/file-1' } }, { meta: null }],
      invalidPayload: figmaError
    },
    get_file_components: figmaRows('components', {
      key: textField, name: textField, description: textField, node_id: textField, thumbnail_url: rawField,
      containing_frame: [textField, 'containing_frame.name'], created_at: textField, updated_at: textField
    }, { key: 'component-1', name: 'Fixture component', containing_frame: { name: 'Fixture frame' } }),
    list_comments: figmaRows('comments', {
      id: textField, message: textField,
      user_id: field => textField(defaultValue(field, 'user.id')),
      user_handle: field => textField(defaultValue(field, 'user.handle')),
      created_at: textField, resolved_at: rawField,
      parent_id: field => '(' + field + ' == `null` && `[null]` || [' + textField(field) + ']) | [0]'
    }, { id: 'fixture-comment', message: 'Fixture', user: { id: '7', handle: 'fixture-user' }, parent_id: 3 }, true),
    list_file_versions: figmaRows('versions', {
      id: textField, created_at: textField, label: textField, description: textField, user_handle: [textField, 'user.handle']
    }, { id: 'fixture-version', label: 'Fixture', user: { handle: 'fixture-user' } }),
    list_team_projects: figmaRows('projects', { id: textField, name: textField }, { id: 'fixture-project', name: 'Fixture' })
  },
  npm: {
    get_organization: npmProfile,
    get_package: npmPackage,
    get_package_dependencies: npmPackage,
    get_package_dependents: npmPackage,
    get_package_downloads: npmPackage,
    get_package_readme: npmPackage,
    get_package_version: npmPackage,
    get_package_versions: npmPackage,
    get_user_packages: npmProfile,
    get_user_profile: npmProfile,
    search_packages: { ...arrayField(npmObject, 'objects'), omitEmptyQuery: ['q'] }
  },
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
    list_users_for_workspace: { responseDecoder: 'asana-workspace-users', payloads: [{ data: [] }, { data: [{ gid: 'fixture-user', name: 'Fixture' }] }] },
    list_workspaces: asanaList,
    search_tasks: asanaList
  },
  gitlab: {
    get_file_content: objectWith(object, ['file_path', 'content'], { file_path: 'docs/README.md', content: 'Zml4dHVyZQ==' }),
    get_issue: { predicate: object + ' && (contains(keys(@), \'id\') || contains(keys(@), \'iid\'))', payloads: [objectFixture] },
    get_merge_request: { predicate: object + ' && (contains(keys(@), \'id\') || contains(keys(@), \'iid\'))', payloads: [objectFixture] },
    get_merge_request_diff: {
      predicate: object + ' && ' + knownKeys(['changes']),
      payloads: [
        { iid: 7, changes: [{ old_path: 'docs/a.md', new_path: 'docs/b.md', diff: '@@ -1 +1 @@', renamed_file: true }], overflow: false },
        { changes: [] }
      ]
    },
    get_project: { predicate: object + ' && (contains(keys(@), \'id\') || contains(keys(@), \'iid\'))', payloads: [objectFixture] },
    get_user_profile: {
      gitlabUserProfile: true,
      emptyAsMissing: ['username'],
      responseShape: "type(@) == 'array' || (type(@) == 'object' && type(message) != 'string' && type(error) != 'string')",
      payloads: [{ id: 42, username: 'fixture' }, [{ id: 42, username: 'fixture' }], []]
    },
    list_branches: list,
    list_commits: list,
    list_issues: list,
    list_merge_requests: list,
    list_notes: list,
    list_pipeline_jobs: list,
    list_pipelines: list,
    list_projects: { ...list, alternateBooleans: true },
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
    list_priorities: list,
    list_projects: arrayField(jiraObject, 'values'),
    list_sprints: arrayField(jiraObject, 'values'),
    search_users: list
  },
  confluence: {
    get_page: {
      ...objectWith(confluenceObject, ['id', 'title', 'spaceId']),
      confluenceRoute: { endpoint: '/wiki/api/v2/pages/{{page_id}}', query: { 'body-format': 'storage' } }
    },
    get_page_children: {
      responseShape: confluenceResults.predicate,
      payloads: [{ results: [{ id: '315', title: 'Child page', spaceId: '42', childPosition: 1 }] }, { results: [] }],
      invalidPayload: { error: { message: 'Fixture error' } },
      emptyAsMissing: ['cursor']
    },
    get_space: objectWith(confluenceObject, ['id', 'key', 'name']),
    get_user_profile: {
      ...objectWith(confluenceObject, ['accountId', 'displayName', 'publicName'], { accountId: 'fixture-user' }),
      emptyAsMissing: ['account_id'],
      confluenceRoute: { endpoint: '/wiki/rest/api/user/current', query: { accountId: '{{account_id?}}' } }
    },
    list_comment_replies: {
      ...confluenceResults,
      emptyAsMissing: ['cursor', 'body_format'],
      confluenceRoute: {
        endpoint: '/wiki/api/v2/footer-comments/{{comment_id}}/children',
        query: { limit: '{{limit}}', cursor: '{{cursor?}}', 'body-format': '{{body_format}}' },
        defaults: { limit: 25, body_format: 'storage' }
      }
    },
    list_comments: confluenceResults,
    list_inline_comments: confluenceResults,
    list_labels: confluenceResults,
    list_page_attachments: confluenceResults,
    list_page_versions: confluenceResults,
    list_pages: {
      ...confluenceResults,
      emptyAsMissing: ['space_id', 'sort', 'cursor'],
      confluenceRoute: {
        endpoint: '/wiki/api/v2/pages',
        query: { limit: '{{limit}}', sort: '{{sort?}}', cursor: '{{cursor?}}' },
        defaults: { limit: 25 }
      }
    },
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
    get_flaky_tests: { ...item, circleciProjectSlug: true },
    get_job: {
      responseShape: object + " && (" + knownKeys(['id', 'login', 'slug'])
        + " || (type(number) == 'number' && type(project.slug) == 'string'))",
      payloads: [objectFixture, { number: 42, project: { slug: 'gh/fixture/project' }, status: 'success' }],
      circleciProjectSlug: true
    },
    get_job_artifacts: {
      responseShape: circleItems.predicate,
      payloads: [{ items: [{ path: 'reports/fixture.txt', node_index: 0, url: 'https://artifacts.example/fixture.txt' }],
        next_page_token: 'fixture-next' }, { items: [], next_page_token: null }],
      circleciProjectSlug: true
    },
    get_job_tests: {
      responseShape: circleItems.predicate,
      payloads: [{ items: [{ name: 'fixture-test', result: 'failure', message: 'Fixture test failed', run_time: 0.25 }],
        next_page_token: 'fixture-next' }, { items: [], next_page_token: null }],
      circleciProjectSlug: true
    },
    get_pipeline: circleItem,
    get_pipeline_config: item,
    get_pipeline_workflows: circleItems,
    get_project: { ...circleItem, circleciProjectSlug: true },
    get_project_workflow_metrics: { ...circleItems, circleciProjectSlug: true },
    get_workflow: circleItem,
    get_workflow_job_metrics: { ...circleItems, circleciProjectSlug: true },
    get_workflow_jobs: circleItems,
    get_workflow_runs: { ...circleItems, circleciProjectSlug: true },
    list_context_env_vars: circleItems,
    list_contexts: circleItems,
    list_env_vars: { ...circleItems, circleciProjectSlug: true },
    list_pipelines: { responseShape: circleItems.predicate, payloads: circleItems.payloads,
      circleciProjectSlug: true, circleciPipelineMine: true },
    list_schedules: { ...circleItems, circleciProjectSlug: true }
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
    get_service_dependencies: ddEither,
    get_slo: ddData,
    get_slo_history: ddData,
    get_synthetics_results: ddOptional('results'),
    get_synthetics_test: ddEither,
    get_usage_summary: ddEither,
    get_user: ddData,
    list_api_keys: ddData,
    list_dashboards: ddOptional('dashboards'),
    list_downtimes: { payloads: ddData.payloads, responseShape: ddData.predicate, datadogCurrentDowntimes: true, invalidPayload: { errors: ['fixture'] } },
    list_host_tags: ddOptional('tags'),
    list_hosts: ddOptional('host_list'),
    list_incidents: ddData,
    list_metric_tags: ddOptional('tags'),
    list_monitor_downtimes: ddEither,
    list_monitor_tags: ddOptional('tags'),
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
  priceline: pricelineReads(),
  reddit: {
    get_me: redditThing('me', redditUser, ['name', 'id'], redditProfileRows),
    get_subreddit: redditThing('subreddit', redditSubreddit, ['display_name'], [
      { display_name: 'fixture', title: 'Fixture community', subscribers: '555', over18: false }
    ], 'subreddit'),
    get_user: redditThing('user', redditUser, ['name', 'id'], redditProfileRows, 'username'),
    list_flairs: {
      responseShape: array,
      extract: '{flairs: ' + mapRows('@', { id: redditText, text: redditText, text_editable: redditBoolean }) + '}',
      payloads: [[{ id: 'fixture', text: 'Fixture flair', text_editable: true }, {}, null], []],
      redditPath: 'subreddit'
    },
    list_popular_subreddits: redditSubscriptions,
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
    get_user: { responseDecoder: 'vercel-web', payloads: [{ user: { uid: 'fixture-user', username: 'fixture' } }] },
    list_deployments: arrayField(vercelObject, 'deployments'),
    list_domains: arrayField(vercelObject, 'domains'),
    list_projects: { responseDecoder: 'vercel-web', payloads: [{ projects: arrayFixture }, { projects: [] }] },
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
    get_featured_content: {
      wikipediaRest: true, emptyAsMissing: ['date'],
      responseShape: wikiEnvelope + ' && ' + knownKeys(['tfa', 'mostread', 'onthisday']),
      payloads: [{ tfa: { title: 'Fixture' } }, { mostread: { articles: [] } }, { onthisday: [] }]
    },
    get_page_summary: {
      wikipediaRest: true,
      responseShape: wikiEnvelope + " && (type(title) == 'string' || type(extract) == 'string' || type(pageid) == 'number')",
      payloads: [{ title: 'Fixture', pageid: 42, extract: 'Fixture extract' }, { pageid: 42 }, { extract: '' }]
    },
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
    const tenantFamily = {
      jira: 'atlassian.net', confluence: 'atlassian.net', retool: 'retool.com', sentry: 'sentry.io', zendesk: 'zendesk.com'
    }[app];
    return Object.entries(operations).map(([action, contract]) => {
      const slug = app + '.' + action;
      return {
        app,
        slug,
        handler: handlers[slug],
        payloads: contract.payloads,
        invalidPayload: contract.invalidPayload || (contract.confluenceRoute ? { error: { message: 'Fixture error' } } : undefined),
        options: {
          expectedShape: contract.predicate && !contract.confluenceRoute ? '(' + contract.predicate + ') || `null`' : undefined,
          responseShape: contract.responseShape || (contract.confluenceRoute ? contract.predicate : undefined),
          responseDecoder: contract.responseDecoder,
          emptyAsMissing: app === 'bsky' && handlers[slug].params.properties.cursor ? ['cursor'] : contract.emptyAsMissing,
          npmPackageName: contract.npmPackageName,
          redditPath: contract.redditPath,
          wikipediaRest: contract.wikipediaRest,
          circleciProjectSlug: contract.circleciProjectSlug,
          circleciPipelineMine: contract.circleciPipelineMine,
          confluenceRoute: contract.confluenceRoute,
          gitlabUserProfile: contract.gitlabUserProfile,
          datadogCurrentDowntimes: contract.datadogCurrentDowntimes,
          publicAppView: app === 'bsky' ? true : undefined,
          repeatQuery: contract.repeatQuery,
          sampleStringArrays: !!contract.repeatQuery,
          alternateBooleans: contract.alternateBooleans,
          omitEmptyQuery: contract.omitEmptyQuery,
          extract: contract.extract,
          pagination: contract.pagination,
          csrf: app === 'retool' ? 'retool-cookie' : undefined,
          tenantFamily
        }
      };
    });
  });
}

export function coinbaseCohortCases() {
  const handlers = require('../catalog/handlers/coinbase.js');
  return Object.entries(handlers).filter(([, handler]) => handler.responseContract).map(([slug, handler]) => ({
    slug, handler, options: {
      ...(handler.params.properties.quote_currency ? { emptyAsMissing: ['quote_currency'] } : {}),
      ...(slug === 'coinbase.compare_asset_prices' ? { sampleStringArrays: true } : {})
    }
  }));
}

export function leetCodeCohortCases() {
  const handlers = require('../catalog/handlers/leetcode.js');
  const problem = { title: 'Fixture problem', titleSlug: 'fixture-problem' };
  const profile = { username: 'fixture-user', profile: { ranking: 12 } };
  const fixtures = {
    get_code_snippets: { codeSnippets: [{ lang: 'JavaScript', langSlug: 'javascript', code: 'return 1' }] },
    get_contest_history: [{ attended: true, ranking: 4, contest: { title: 'Fixture contest' } }],
    get_contest_ranking: { rating: 1234, globalRanking: 42 },
    get_current_user: { isSignedIn: true, username: 'fixture-user', userId: '7' },
    get_daily_challenge: { date: '2026-12-15', question: problem },
    get_problem: problem,
    get_problem_hints: { ...problem, hints: ['Fixture hint'] },
    get_problem_solution: { solution: { id: '3', title: 'Fixture solution' } },
    get_problem_stats: { ...problem, questionId: '9', likes: 12 },
    get_similar_problems: { similarQuestions: '[]' },
    get_submission: { statusCode: 10, question: problem, lang: { name: 'javascript' } },
    get_user_badges: { badges: [{ id: '3', displayName: 'Fixture badge' }] },
    get_user_calendar: { userCalendar: { activeYears: [2026], streak: 2 } },
    get_user_language_stats: { languageProblemCount: [{ languageName: 'JavaScript', problemsSolved: 3 }] },
    get_user_profile: profile,
    get_user_progress: { numAcceptedQuestions: [{ difficulty: 'EASY', count: 3 }] },
    get_user_skill_stats: { tagProblemCounts: { advanced: [], intermediate: [], fundamental: [] } },
    get_user_submit_stats: { submitStats: { acSubmissionNum: [{ difficulty: 'Easy', count: 3, submissions: 4 }] } },
    list_discussions: { totalNum: 1, edges: [{ node: { id: '3', title: 'Fixture discussion' } }] },
    list_favorites: { allFavorites: [{ idHash: 'fixture-favorite', name: 'Fixture list' }] },
    list_problems: { totalNum: 1, data: [problem] },
    list_recent_submissions: [{ id: '42', ...problem, lang: 'javascript' }],
    list_submissions: { lastKey: 'fixture-next', hasNext: true, submissions: [{ id: '42', ...problem }] },
    list_topic_tags: { edges: [{ node: { name: 'Fixture tag', slug: 'fixture-tag' } }] }
  };
  return Object.entries(fixtures).map(([action, payload]) => {
    const slug = 'leetcode.' + action;
    const handler = handlers[slug];
    const { responseKey, requiresSignedIn } = handler.queryContract;
    const payloads = [{ data: { [responseKey]: payload } }];
    if (!requiresSignedIn) payloads.push({ data: { [responseKey]: null } });
    const options = action === 'list_problems' ? { sampleStringArrays: true, emptyAsMissing: ['searchKeywords', 'tags'] } : {};
    return { slug, handler, payloads, options };
  });
}

export function meticulousCohortCases() {
  const handlers = require('../catalog/handlers/meticulous.js');
  const options = {
    'meticulous.get_test_run_diffs': { ignoredArguments: ['only_with_screenshot_diffs'] },
    'meticulous.get_test_run_coverage': { ignoredArguments: ['category', 'route_filter', 'limit'] },
    'meticulous.get_test_run_test_cases': { variableBindings: { excludePasses: '!include_passes' } },
    'meticulous.search_sessions': { variableBindings: {
      includeEmptySessions: 'include_empty_sessions', includeAutomatedSessions: 'include_automated_sessions'
    }, sampleBooleanCombinations: true }
  };
  return Object.entries(handlers).filter(([, handler]) => handler.queryContract).map(([slug, handler]) => {
    const { responseKey, responseKind } = handler.queryContract;
    const payloads = responseKind === 'array'
      ? [{ data: { [responseKey]: arrayFixture } }, { data: { [responseKey]: [] } }]
      : [{ data: { [responseKey]: responseKind === 'signed-in-user' ? { isSignedIn: true, user: objectFixture } : objectFixture } }];
    return { slug, handler, payloads, options: options[slug] || {} };
  });
}

export function mediumCohortCases() {
  const handlers = require('../catalog/handlers/medium.js');
  return Object.entries(handlers).filter(([, handler]) => handler.queryContract).map(([slug, handler]) => {
    const { responseKey } = handler.queryContract;
    const envelope = { data: { [responseKey]: objectFixture } };
    const options = slug === 'medium.get_post_responses' ? { emptyAsMissing: ['cursor'] } : {};
    return { slug, handler, payloads: [envelope, [{ ...envelope, errors: [] }]], options };
  });
}

export function mediumViewerCohortCases() {
  const handlers = require('../catalog/handlers/medium.js');
  return Object.entries(handlers).filter(([, handler]) => handler.viewerRead).map(([slug, handler]) => ({ slug, handler }));
}

export function newRelicCohortCases() {
  const handlers = require('../catalog/handlers/newrelic.js');
  const entity = { guid: 'fixture-entity', name: 'Fixture entity', tags: [{ key: 'environment', values: ['fixture'] }] };
  const dashboard = { guid: 'fixture-dashboard', name: 'Fixture dashboard', pages: [{
    guid: 'fixture-page', name: 'Overview', widgets: [{ id: 'fixture-widget', title: 'Requests', visualization: { id: 'viz.line' } }]
  }] };
  const account = { id: 122, name: 'Fixture account' };
  const entitySearch = entities => ({ actor: { entitySearch: { count: 1, results: { entities, nextCursor: null } } } });
  const alertSearch = (key, result) => ({ actor: { account: { alerts: { [key]: result } } } });
  const fixtures = {
    get_current_user: [{ actor: {
      user: { id: 10, name: 'Fixture user', email: 'synthetic@example.invalid' },
      accounts: [account], organization: { id: 'fixture-org', name: 'Fixture organization' }
    } }],
    get_dashboard: [{ actor: { entity: dashboard } }],
    get_entity: [{ actor: { entity } }],
    list_accounts: [{ currentUser: { accounts: [account] } }, { currentUser: { accounts: [] } }],
    list_alert_policies: [
      alertSearch('policiesSearch', { policies: [{ id: '21', name: 'Fixture policy', incidentPreference: 'PER_POLICY' }], totalCount: 1, nextCursor: null }),
      alertSearch('policiesSearch', { policies: [], totalCount: 0, nextCursor: null })
    ],
    list_dashboards: [entitySearch([dashboard]), entitySearch([])],
    list_entity_tags: [{ actor: { entity: { tags: entity.tags } } }, { actor: { entity: { tags: [] } } }, { actor: { entity: {} } }],
    list_event_types: [{ actor: { account: { nrql: { results: [{ eventType: 'FixtureEvent' }] } } } }],
    list_nrql_conditions: [
      alertSearch('nrqlConditionsSearch', { nrqlConditions: [{ id: '3', name: 'Fixture condition', policyId: '21', enabled: true }], nextCursor: null }),
      alertSearch('nrqlConditionsSearch', { nrqlConditions: [], nextCursor: null })
    ],
    search_entities: [entitySearch([entity]), entitySearch([])]
  };
  return Object.entries(fixtures).map(([action, results]) => {
    const slug = 'newrelic.' + action;
    return { slug, handler: handlers[slug], payloads: results.map(data => ({ data })) };
  });
}

export function starbucksOrchestraCohortCases() {
  const handlers = require('../catalog/handlers/starbucks.js');
  return [
    ['get_favorite_products', { favoriteProducts: [{ id: 'fixture-favorite', name: 'Fixture drink' }] }, { favoriteProducts: [] }],
    ['get_previous_orders', { previousOrders: [{ orderId: 'fixture-order', basket: { items: [{ name: 'Fixture drink' }] } }] },
      { previousOrders: [] }],
    ['get_store_time_slots', { storeByNumber: { scheduledOrdering: { slots: [{ time: 'fixture-time', available: true }] } } },
      { storeByNumber: { scheduledOrdering: { slots: [] } } }]
  ].map(([action, ...payloads]) => ({ slug: 'starbucks.' + action, handler: handlers['starbucks.' + action], payloads }));
}

export function pinterestReadCohortCases() {
  const handlers = require('../catalog/handlers/pinterest.js');
  const page = { page_size: '{{page_size}}' };
  const user = { username: '{{username}}' };
  const pin = { id: 'fixture-pin', title: 'Fixture', images: { orig: { url: 'https://image.example.test/pin.jpg' } } };
  const profile = { id: 'fixture-user', first_name: 'Fixture', last_name: 'User' };
  const board = { id: 'fixture-board', name: 'Fixture board', owner: { username: 'fixture' } };
  const cases = {
    get_board_pins: ['board', { board_id: '{{board_id}}', board_url: '{{board_url}}', field_set_key: 'react_grid_pin', ...page }, [pin]],
    get_board_sections: ['board', { board_id: '{{board_id}}' }, [{ id: 'fixture-section', title: 'Ideas', pin_count: 2 }]],
    get_home_feed: ['home', { field_set_key: 'hifi', in_nux: false, prependPartner: [], prependUserNews: false }, [pin]],
    get_notification_counts: ['home', {}, { news: 2 }],
    get_pin: ['pin', { id: '{{pin_id}}', field_set_key: 'detailed' }, pin],
    get_related_pins: ['pin', { pin: '{{pin_id}}', ...page, field_set_key: 'unauth_react' }, [pin]],
    get_user_pins: ['created', { ...user, field_set_key: 'grid_item', ...page }, [pin]],
    get_user_profile: ['user', { ...user, field_set_key: 'profile' }, profile],
    list_boards: ['user', {
      ...user, ...page, privacy_filter: 'all', sort: 'last_pinned_to', field_set_key: 'profile_grid_item', include_board_pins: false
    }, [board]],
    list_followers: ['followers', { ...user, ...page }, [profile]],
    list_following: ['following', { ...user, ...page }, [profile]],
    search_boards: ['search-boards', { query: '{{query}}', scope: 'boards', field_set_key: 'unauth_react', ...page }, { results: [board] }],
    search_pins: ['search-pins', { query: '{{query}}', scope: 'pins', field_set_key: 'unauth_react', ...page }, { results: [pin] }]
  };
  return Object.entries(cases).map(([action, [source, options, payload]]) => {
    const slug = 'pinterest.' + action;
    const handler = handlers[slug];
    const bookmark = handler.params.properties.bookmark ? { bookmark: true } : {};
    return { slug, handler, resource: { source, options, ...bookmark }, payload };
  });
}

export function htmlReadCohortCases() {
  return Object.entries(require('../catalog/handlers/hackernews.js')).map(([slug, handler]) => ({ slug, handler }));
}

export function reviewedHtmlCohortCases() {
  return ['stackoverflow', 'ticketmaster'].flatMap(app =>
    Object.entries(require('../catalog/handlers/' + app + '.js'))
      .filter(([, handler]) => handler.htmlContract)
      .map(([slug, handler]) => ({ slug, handler })));
}

export function mongodbSessionCohortCases() {
  const handlers = require('../catalog/handlers/mongodb.js');
  return Object.entries(handlers).filter(([, handler]) => handler.sessionContext).map(([slug, handler]) => ({
    slug, handler,
    payloads: handler.responseKind === 'array' ? [arrayFixture, []] : [objectFixture, {}],
    options: { sessionContext: handler.sessionContext, responseShape: handler.responseKind === 'array' ? array : envelope }
  }));
}

export function commerceDashboardCohortCases() {
  const stripe = require('../catalog/handlers/stripe.js');
  const cloudflare = require('../catalog/handlers/cloudflare.js');
  const stripeSuccess = "type(@) == 'object' && contains(`[null,false,0,\"\"]`, error)";
  const cfSuccess = "type(@) == 'object' && success != `false` && type(error) != 'string' && type(message) != 'string'";
  const cfObjects = ['get_user', 'get_zone', 'get_ruleset'];
  const cfLists = ['get_zone_settings', 'list_dns_records', 'list_email_routing_rules', 'list_page_rules', 'list_rulesets',
    'list_ssl_certificates', 'list_waiting_rooms', 'list_worker_routes', 'list_zones'];
  const stripeActions = [
    'get_account', 'get_balance', 'get_customer', 'get_event', 'get_invoice', 'get_payment_intent', 'get_price',
    'get_product', 'get_subscription', 'list_balance_transactions', 'list_customers', 'list_events', 'list_invoices',
    'list_payment_intents', 'list_prices', 'list_products', 'list_subscriptions', 'search_customers', 'search_invoices',
    'search_payment_intents', 'search_subscriptions'
  ];
  const stripeCases = stripeActions.map(action => {
    const slug = 'stripe.' + action;
    const handler = stripe[slug];
    const list = /^(?:list|search)_/.test(action);
    const cursor = action.startsWith('list_');
    const emptyAsMissing = Object.entries(handler.params.properties).filter(([name, property]) =>
      property.type === 'string' && !property.enum && !(handler.params.required || []).includes(name)).map(([name]) => name);
    const responseShape = stripeSuccess + (list ? " && type(data) == 'array'"
      : action === 'get_balance' ? '' : " && type(id) == 'string'");
    const payloads = list
      ? [{ object: 'list', data: [{ id: 'resource_P1' }], has_more: true }, { object: 'list', data: [], has_more: false }]
      : [action === 'get_balance' ? { object: 'balance', available: [], pending: [] } : { id: 'resource_A' }];
    return {
      slug, handler, payloads,
      invalidPayload: { ...payloads[0], error: { message: 'Fixture bad request' } },
      options: {
        dashboardRead: 'stripe', responseShape,
        ...(emptyAsMissing.length ? { emptyAsMissing } : {}),
        ...(cursor ? { pagination: { param: 'starting_after', next: 'has_more == `true` && data[-1].id || `null`' } } : {})
      }
    };
  });
  const cfCases = [...cfObjects, ...cfLists].map(action => {
    const slug = 'cloudflare.' + action;
    const list = cfLists.includes(action);
    const payloads = list
      ? [{ success: true, result: [{ id: 'resource_A' }], result_info: { page: 1, per_page: 20 } }, { success: true, result: [] }]
      : [{ success: true, result: { id: 'resource_A' } }];
    return {
      slug, handler: cloudflare[slug], payloads,
      invalidPayload: { ...payloads[0], success: false, errors: [{ code: 10000, message: 'Fixture rejected' }] },
      options: { dashboardRead: 'cloudflare', responseShape: cfSuccess + " && type(result) == '" + (list ? 'array' : 'object') + "'" }
    };
  });
  return [...stripeCases, ...cfCases];
}

export function lucidReadCohortCases() {
  const handlers = require('../catalog/handlers/lucid.js');
  const lucidObject = envelope + " && type(error) != 'object'";
  const optionsByAction = {
    get_document_count: { field: 'count', type: 'number', payloads: [{ count: 3 }, {}] },
    get_user_permissions: { field: 'permissions', type: 'array', payloads: [{ permissions: ['read'] }, {}] },
    search_documents: { field: 'documents', type: 'array', payloads: [{ documents: arrayFixture }, {}], omitEmptyQuery: ['search'] },
    list_account_users: { payloads: [['fixture-user'], []] },
    list_documents: { emptyAsMissing: ['search'] },
    list_folder_entries: { emptyAsMissing: ['parent_id'] }
  };
  const lists = new Set(['get_document_pages', 'list_account_users', 'list_documents', 'list_folder_entries', 'list_groups']);
  return Object.entries(handlers).filter(([, handler]) => handler.readContract).map(([slug, handler]) => {
    const action = slug.slice('lucid.'.length);
    const { field, type, payloads, ...controls } = optionsByAction[action] || {};
    const { host, responseDecoder } = handler.readContract;
    const isList = lists.has(action);
    const responseShape = isList ? array : lucidObject
      + (field ? " && (!contains(keys(@), '" + field + "') || type(" + field + ") == '" + type + "')" : '');
    return {
      slug, handler,
      payloads: payloads ?? (responseDecoder ? ['owner', { role: 'viewer' }] : isList ? [arrayFixture, []] : [objectFixture]),
      options: {
        lucidHost: host,
        ...(handler.sessionContext ? { sessionContext: handler.sessionContext } : {}),
        ...(responseDecoder ? { responseDecoder } : { responseShape }),
        ...controls
      }
    };
  });
}

export function linearReadCohortCases() {
  const handlers = require('../catalog/handlers/linear.js');
  return Object.entries(handlers).filter(([, handler]) => handler.linearQueryContract).map(([slug, handler]) => ({ slug, handler }));
}

export function posthogSessionCohortCases() {
  const handlers = require('../catalog/handlers/posthog.js');
  const reads = {
    item: ['get_action', 'get_cohort', 'get_dashboard', 'get_experiment', 'get_feature_flag', 'get_insight',
      'get_organization', 'get_person', 'get_project', 'get_survey'],
    page: ['list_actions', 'list_annotations', 'list_cohorts', 'list_dashboards', 'list_event_definitions',
      'list_events', 'list_experiments', 'list_feature_flags', 'list_insights', 'list_persons', 'list_projects',
      'list_property_definitions', 'list_surveys']
  };
  return Object.entries(reads).flatMap(([kind, operations]) => operations.map(action => {
    const slug = 'posthog.' + action;
    const handler = handlers[slug];
    const emptyAsMissing = Object.entries(handler.params.properties).filter(([name, property]) =>
      property.type === 'string' && !property.enum && !(handler.params.required || []).includes(name)).map(([name]) => name);
    const page = kind === 'page';
    return {
      slug, handler,
      payloads: page ? [{ results: arrayFixture, next: 'fixture-next' }, { results: [] }, {}] : [objectFixture],
      options: {
        sessionContext: handler.sessionContext,
        responseShape: posthogObject + (page ? " && (!contains(keys(@), 'results') || type(results) == 'array')" : ''),
        ...(emptyAsMissing.length ? { emptyAsMissing } : {})
      }
    };
  }));
}

export function amplitudeCohortCases() {
  const handlers = require('../catalog/handlers/amplitude.js');
  const dateRange = { intervalStart: '{{interval_start}}', intervalEnd: '{{interval_end}}' };
  const variables = {
    get_current_user: { product: 'analytics' }, get_org_data: { product: 'analytics' },
    get_event_volumes: dateRange, get_mtu_volumes: dateRange, get_session_replay_volumes: dateRange,
    list_events: { appId: '{{app_id}}', eventType: '{{event_type}}' },
    list_spaces: { fetchItemCountInSpaces: true },
    search_content: {
      query: '{{query}}', limit: '{{limit}}', appIds: [], isArchived: '{{is_archived}}', isGenerated: false,
      isOfficial: false, isTemplate: false, lastModifiedAfter: 0, searchContentTypes: '{{content_types}}',
      sortDirection: '{{sort_direction}}', sortOrder: '{{sort_order}}', spaceIds: [], owners: '{{owners}}'
    }
  };
  const fixtures = {
    allColorPalettes: [{ id: 'palette-1', name: 'Fixture palette', lightModeColors: ['#123456'] }],
    currentUser: { id: 'user-1', email: 'user@example.test', name: 'Fixture user' },
    getActiveOrgEntitlements: [{ type: 'ANALYTICS', quota: 100, quotaType: 'REQUESTS' }],
    orgEventVolumesByMonth: [{ month: '2026-01', totalEvents: 123, billedEvents: 120 }],
    orgMTUVolumesByMonth: [{ month: '2026-01', totalMTUs: 30, billedMTUs: 25 }],
    org: { id: 'fixture-org_42', name: 'Fixture org' },
    personalSpace: { id: 'space-1', name: 'Personal Space', pinnedItems: [] },
    canAddReport: false,
    orgSessionReplayVolumesByMonth: [{ month: '2026-01', totalSessionReplays: 20, billedSessionReplays: 15 }],
    eventProperties: ['Fixture event property'],
    orgs: [{ orgId: 'fixture-org_42', name: 'Fixture org' }],
    teamSpaces: [{ id: 'space-1', name: 'Fixture space', itemCount: 2 }],
    users: [{ id: 'user-1', email: 'user@example.test' }],
    unisearchContentSearch: { results: [{ entity: { entityId: 'chart-1', name: 'Fixture chart' } }], totalHits: 1 }
  };
  return Object.entries(handlers).map(([slug, handler]) => {
    const action = slug.split('.')[1];
    const { responseKey, responseKind } = handler.queryContract;
    const defaults = action === 'search_content'
      ? { limit: 30, is_archived: false, owners: [], content_types: [], sort_direction: 'DESC', sort_order: 'RELEVANCE' }
      : undefined;
    const payloads = [{ data: { [responseKey]: fixtures[responseKey] } }];
    if (responseKind === 'array') payloads.push({ data: { [responseKey]: [] } });
    return { slug, handler, options: { variables: variables[action] || {}, defaults, sampleStringArrays: true }, payloads };
  });
}

export function tumblrDashboardCohortCases() {
  const handlers = require('../catalog/handlers/tumblr.js');
  const shapes = {
    get_blocks: 'blockedTumblelogs',
    get_blog_followers: 'users',
    get_blog_following: 'blogs',
    get_blog_info: 'blog',
    get_blog_likes: 'likedPosts',
    get_blog_notifications: 'notifications',
    get_blog_posts: 'posts',
    get_current_user: 'user',
    get_dashboard: 'posts',
    get_draft_posts: 'posts',
    get_filtered_tags: 'filteredTags',
    get_post: null,
    get_post_notes: 'notes',
    get_queued_posts: 'posts',
    get_recommended_blogs: 'blogs',
    get_submissions: 'posts',
    get_user_following: 'blogs',
    get_user_likes: 'liked_posts',
    get_user_limits: null,
    search_tagged: null
  };
  const success = "(type(@) != 'object' || (type(error) != 'string' && type(errors) != 'string' && type(errors) != 'array'"
    + " && !(type(meta.status) == 'number' && meta.status >= `400`)))";
  const extract = "((type(@) == 'object' && contains(keys(@), 'response') && {value: response} || {value: @}) | value)";
  return Object.entries(shapes).map(([action, field]) => {
    const slug = 'tumblr.' + action;
    const handler = handlers[slug];
    const objectField = field === 'blog' || field === 'user';
    const directArray = action === 'search_tagged';
    const shape = field ? "type(@) == 'object' && type(" + field + ") == '" + (objectField ? 'object' : 'array') + "'"
      : directArray ? "type(@) == 'array'" : "type(@) == 'object' && " + success;
    const emptyAsMissing = Object.entries(handler.params.properties).filter(([name, property]) =>
      property.type === 'string' && !property.enum && !(handler.params.required || []).includes(name)).map(([name]) => name);
    const record = { id: 'fixture_123' };
    const fixture = field ? { [field]: objectField ? record : [record] } : directArray ? [record] : record;
    const empty = field ? { [field]: objectField ? {} : [] } : directArray ? [] : {};
    return {
      slug, handler, payloads: [{ meta: { status: 200 }, response: fixture }, empty],
      invalidPayloads: [{ response: fixture, meta: { status: 403 } }, { response: null }, { response: 'wrong shape' }],
      options: {
        dashboardRead: 'tumblr', extract, responseShape: success + ' && (' + extract + ' | ' + shape + ')',
        ...(emptyAsMissing.length ? { emptyAsMissing } : {})
      }
    };
  });
}

const pageReadSamples = {
  'ganalytics.check_compatibility': [
    { property_id: '123' },
    { property_id: '456', dimensions: ['country'], metrics: ['activeUsers'] }
  ],
  'ganalytics.run_batch_report': [
    { property_id: '123', reports: [{ metrics: ['activeUsers'], start_date: 'yesterday', end_date: 'today' }] },
    { property_id: '456', reports: [
      { metrics: ['eventCount'], dimensions: ['country'], start_date: '7daysAgo', end_date: 'today', limit: 50 },
      { metrics: ['sessions'], start_date: '7daysAgo', end_date: 'yesterday' }
    ] }
  ],
  'ganalytics.run_report': [
    { property_id: '123', metrics: ['activeUsers'], start_date: 'yesterday', end_date: 'today' },
    { property_id: '456', metrics: ['sessions'], dimensions: ['country'], start_date: '7daysAgo', end_date: 'today',
      dimension_filter: '{"filter":{"fieldName":"country","stringFilter":{"value":"US"}}}',
      order_by: '[{"metric":{"metricName":"sessions"},"desc":true}]', offset: 20, limit: 20 }
  ],
  'ganalytics.run_realtime_report': [
    { property_id: '123', metrics: ['activeUsers'] },
    { property_id: '456', metrics: ['eventCount'], dimensions: ['eventName'],
      metric_filter: '{"filter":{"fieldName":"eventCount","numericFilter":{"operation":"GREATER_THAN","value":{"int64Value":"0"}}}}',
      limit: 20 }
  ],
  'steam.get_app_reviews': [
    { appid: 620 },
    { appid: 440, language: 'spanish', num_per_page: 10, cursor: 'page+2/=', filter: 'recent', review_type: 'negative' }
  ]
};

export function pageReadCohortCases() {
  const apps = {
    airbnb: ['get_listing_from_page', 'get_search_results'],
    airtable: ['list_workspaces'],
    aws: ['get_current_user', 'list_regions'],
    azure: null,
    bitbucket: ['get_file_content'],
    clickhouse: null,
    cockroachdb: null,
    dockerhub: null,
    ebay: ['get_current_user'],
    facebook: ['get_current_user'],
    figma: ['get_current_user', 'get_team_info', 'list_files', 'list_recent_files', 'list_teams'],
    fiverr: ['draft_message', 'get_current_page_context'],
    ganalytics: ['check_compatibility', 'get_active_property', 'get_current_user', 'get_metadata',
      'list_accounts', 'run_batch_report', 'run_realtime_report', 'run_report'],
    gcal: null,
    gcloud: null,
    gemini: ['get_conversation', 'get_current_user', 'list_conversations'],
    glama: null,
    gmaps: ['get_current_view', 'get_directions_info'],
    homedepot: ['get_store_context'],
    minimax: ['get_current_user'],
    netlify: ['get_env_var', 'list_env_vars'],
    snowflake: ['diagnose', 'get_session', 'list_worksheets', 'list_folders', 'list_dashboards'],
    stackoverflow: ['get_similar_questions', 'search_questions'],
    steam: ['get_app_reviews', 'get_current_user'],
    supabase: null,
    telegram: null,
    temporal: null,
    terraform: ['list_state_versions'],
    twitch: null,
    whatsapp: null
  };
  const tabOrigins = { aws: 'https://us-west-2.console.aws.amazon.com' };
  // A handler with a boundRead contract needs no entry in the list above.
  const boundReads = readdirSync(new URL('../catalog/handlers/', import.meta.url)).filter(file => file.endsWith('.js')).sort()
    .flatMap(file => Object.entries(require('../catalog/handlers/' + file)))
    .filter(([, handler]) => handler?.boundRead)
    .map(([slug, handler]) => ({ slug, handler, tabOrigin: handler.boundRead.exampleOrigin }));
  return Object.entries(apps).flatMap(([app, actions]) => Object.entries(require('../catalog/handlers/' + app + '.js'))
    .filter(([slug, handler]) => handler.sideEffectClass === 'read' && (!actions || actions.includes(slug.slice(app.length + 1))))
    .map(([slug, handler]) => ({
      slug, handler, sampleArgs: pageReadSamples[slug],
      tabOrigin: tabOrigins[app]
    }))).filter(item => !item.handler.boundRead).concat(boundReads);
}

export function consumerReadCohortCases() {
  const address = { assembledAddress: '100 Fixture St' };
  const coordinates = { latitude: 38.25, longitude: -85.75 };
  const listing = {
    propertyId: 41, streetLine: { value: '100 Fixture St' }, price: { value: 525000 },
    sqFt: { value: 1800 }, latLong: { value: coordinates }, listingRemarks: 'A'.repeat(550), isHot: true
  };
  const product = { productNumber: 79, name: 'Latte', formCode: 'iced', starCost: 200 };
  const fixtures = {
    redfin: {
      get_current_user: { data: { loginId: 17, firstName: 'Reader', userPhotoUrl: '/profile.png' } },
      get_favorites: {
        onMarket: [{ property: { id: 41 }, address_data: { display: '100 Fixture St' }, price: 525000 }],
        offMarket: [{ id: 42, address_data: { streetAddress: '200 Fixture St' }, listing: { price: 400000 } }]
      },
      get_property_details: {
        addressSectionInfo: { streetAddress: address, latLong: coordinates, priceInfo: { amount: 525000 }, sqFt: { value: 1800 } },
        mediaBrowserInfo: { photos: { cover: {} } }
      },
      get_property_estimate: {
        predictedValue: 530000, streetAddress: address, comparables: [{ propertyId: 42, lastSoldPrice: { value: 500000 } }]
      },
      get_property_amenities: { amenitiesInfo: { totalAmenities: 1, superGroups: [
        { titleString: 'Interior', amenityGroups: [{ amenityEntries: [{ amenityName: 'Flooring', amenityValues: ['Wood'] }] }] }
      ] } },
      get_property_history: { propertyHistoryInfo: { hasPropertyHistory: true, events: [
        { eventDescription: 'Listed', price: 525000, priceDisplayLevel: 1 },
        { eventDescription: 'Restricted', price: 500000, priceDisplayLevel: 0 }
      ] } },
      get_property_parcel_info: { fipsCode: '21111', apn: 'fixture-parcel', latLong: coordinates, timeZone: 'America/New_York' },
      get_property_risk_factors: { riskFactorData: { floodData: { floodFactor: 1, expandableHeading: 'Minimal' } } },
      get_property_schools: { schoolsAndDistrictsInfo: {
        totalSchoolsServiced: 1, servingThisHomeSchools: [{ name: 'Fixture School', rating: 8, distanceInMiles: 0.4 }]
      } },
      search_locations: { exactMatch: { id: 'region-1', name: 'Fixture' }, sections: [{ rows: [
        { id: 'region-2', name: 'Fixture West', active: true }
      ] }] },
      search_properties: { homes: [listing], searchMedian: { homePrice: 450000, sqFt: 1700, dom: 8 } },
      get_comparable_rentals: { homes: [{
        homeData: { propertyId: 'rent-1', addressInfo: { formattedStreetLine: '300 Fixture St' } },
        rentalExtension: { rentPriceRange: { min: 1800, max: 2400 }, description: 'A'.repeat(350) }
      }], numMatchedHomes: 1 }
    },
    mastodon: {
      get_status: [
        { id: '9007199254740997', content: '<p>Fixture <strong>status</strong> &amp; reply</p>',
          visibility: 'public', account: { id: '42', username: 'reader' }, replies_count: 1, extension_only: 'unreturned' },
        { id: '9007199254740998', content: '<p>Private fixture status</p>', visibility: 'private',
          account: { acct: 'author@example.invalid', display_name: 'Fixture author' }, favourites_count: '2' }
      ]
    },
    starbucks: {
      find_stores: [[{ distance: 1.2, isFavorite: true, store: {
        storeNumber: 'fixture-store', coordinates, amenities: [{ name: 'Pickup' }], mobileOrdering: { availability: 'READY' }
      } }], []],
      get_store_menu: [{ menus: [{ id: 'drinks', children: [{ id: 'espresso', products: [product] }] }] }, { menus: [] }],
      get_product: [{ products: [product] }, { products: [] }],
      get_feed: [
        { streamItems: [{ streamItemId: 'fixture-item', rank: 1, content: { item: { title: 'Fixture Post' } } }], paging: { total: 12 } },
        { streamItems: [], paging: { total: 0 } }
      ],
      get_current_user: [{ user: { accountProfile: { data: { firstName: 'Fixture', birthMonth: 1 } } } }],
      get_cart: [{ ordering: { cart: { current: { 'fixture-item': { product, sizeCode: 'Grande', quantity: 2 } } } } },
        { ordering: { cart: { current: {} } } }],
      get_rewards: [{ rewards: { loyaltyProfile: { data: { progress: { starBalance: 120 }, rewards: [
        { code: 'fixture-tier', totalStarsToEarn: 25, available: true }
      ] } } } }],
      get_earn_rates: [{ accrualEarnRates: { data: { fixture_tender: { standardEarnRate: 2, employeeEarnRate: 3 } } } }],
      get_payment_methods: [
        { wallet: { data: { paymentInstruments: [
          { paymentType: 'Card', paymentInstrumentId: 'fixture-method', accountNumberLastFour: '0123', unprojected: 'fixture-private' },
          { paymentType: 'Card', paymentInstrumentId: 'fixture-malformed', accountNumberLastFour: 'fixture-private' }
        ] } } },
        { wallet: { data: { paymentInstruments: [] } } }
      ]
    }
  };
  return Object.entries(fixtures).flatMap(([app, rows]) => {
    const handlers = require('../catalog/handlers/' + app + '.js');
    return Object.entries(rows).map(([action, fixture]) => {
      const slug = app + '.' + action;
      const handler = handlers[slug];
      const options = { responseDecoder: handler.responseContract.kind };
      const redfin = app === 'redfin';
      if (redfin) options.csrf = 'redfin-cookie';
      if (slug === 'redfin.search_properties') options.emptyAsMissing = ['property_type'];
      if (['starbucks.get_store_menu', 'starbucks.get_product'].includes(slug)) options.omitEmptyQuery = ['storeNumber'];
      const payloads = redfin ? [fixture, {}].map(payload => ({ resultCode: 0, payload })) : fixture;
      return { slug, handler, options, payloads };
    });
  });
}

export function hack2hireCohortCases() {
  const handlers = require('../catalog/handlers/hack2hire.js');
  const comment = { id: 'fixture-comment', content: 'Fixture comment' };
  const question = { id: 'fixture-post', title: 'Fixture question', isLocked: true };
  const paged = row => [{ data: [row], page: 1, perPage: 10, total: 1 }, { data: [], page: 2, perPage: 10, total: 1 }];
  const payloads = {
    get_comment: [comment],
    get_company_question_stats: [{ company: 'FIXTURE', stats: [] }],
    get_completed_question_count: [{ total: 3 }],
    get_current_user: [{ id: 'fixture-user', nickname: 'Fixture' }],
    get_question: [question],
    get_question_neighbors: [{ previous: null, next: question }],
    get_subscription: [{ status: 'ACTIVE' }, null],
    list_comment_replies: paged(comment),
    list_companies: [{ companies: [{ key: 'FIXTURE' }] }],
    list_my_bookmarks: paged({ post: question }),
    list_my_visits: paged({ post: question }),
    list_question_coding_problems: [[{ id: 'fixture-coding-question' }], []],
    list_question_comments: paged(comment),
    list_questions: paged(question)
  };
  return Object.entries(payloads).map(([action, values]) => {
    const slug = 'hack2hire.' + action;
    const handler = handlers[slug];
    const emptyAsMissing = Object.entries(handler.params.properties)
      .filter(([name, field]) => field.type === 'string' && !field.enum && !(handler.params.required || []).includes(name))
      .map(([name]) => name);
    const options = {
      storageRead: 'hack2hire',
      ...(emptyAsMissing.length ? { emptyAsMissing } : {}),
      ...(action === 'list_question_comments' ? { requiredEither: ['postId', 'codingQuestionId'] } : {})
    };
    return { slug, handler, payloads: values.map(data => ({ data, status: { code: 200, message: 'OK' } })), options };
  });
}

export function todoistCohortCases() {
  const handlers = require('../catalog/handlers/todoist.js');
  const comment = { id: 'fixture-comment', item_id: 'fixture-task', content: 'Fixture comment', attachment: { name: 'unreturned' } };
  const label = { id: 'fixture-label', name: 'Fixture', color: 'blue', order: '3', is_favorite: false };
  const project = { id: 'fixture-project', name: 'Fixture', is_shared: true, description: '', parent_id: null };
  const section = { id: 'fixture-section', name: 'Fixture', project_id: project.id, section_order: 3 };
  const task = {
    id: 'fixture-task', content: 'Fixture task', project_id: project.id, priority: '3', checked: true,
    responsible_uid: null, due: { date: '2026-12-16', string: 'today', is_recurring: false },
    deadline: { date: '2026-12-31' }, duration: { amount: '10' }, labels: ['Fixture'], private_extra: 'unreturned'
  };
  const paged = row => [{ results: [row], next_cursor: 'fixture-next+page/=' }, { results: [], next_cursor: null }, { results: [] }];
  const payloads = {
    get_comment: [comment, {}],
    get_label: [label, {}],
    get_project: [project, {}],
    get_section: [section, {}],
    get_task: [task, {}],
    list_collaborators: paged({ id: 'fixture-collaborator', name: 'Fixture', email: 'fixture@example.test' }),
    list_comments: paged(comment),
    list_labels: paged(label),
    list_projects: paged(project),
    list_sections: paged(section),
    list_shared_labels: paged('Fixture'),
    list_tasks: paged(task)
  };
  return Object.entries(payloads).map(([action, values]) => {
    const slug = 'todoist.' + action;
    const handler = handlers[slug];
    const emptyAsMissing = Object.entries(handler.params.properties)
      .filter(([name, field]) => field.type === 'string' && !(handler.params.required || []).includes(name))
      .map(([name]) => name);
    return {
      slug, handler, payloads: values,
      options: { storageRead: 'todoist', ...(emptyAsMissing.length ? { emptyAsMissing } : {}) }
    };
  });
}

export function storefrontReadCohortCases() {
  return ['ebay', 'fiverr', 'instacart', 'amazon', 'walmart'].flatMap(app => Object.entries(require('../catalog/handlers/' + app + '.js'))
    .filter(([, handler]) => handler.storefrontRead)
    .map(([slug, handler]) => ({ slug, handler })));
}

export function craigslistReadCohortCase() {
  const slug = 'craigslist.get_saved_search_counts';
  return {
    slug,
    handler: require('../catalog/handlers/craigslist.js')[slug],
    options: {
      responseShape: array,
      extract: '{searches: ' + mapRows('@', { id: numberField, count: numberField }) + '}'
    }
  };
}

export function dominosGraphqlReadCohortCases() {
  return Object.entries(require('../catalog/handlers/dominos.js'))
    .filter(([, handler]) => handler.queryContract)
    .map(([slug, handler]) => ({ slug, handler }));
}

function airtableReadCohortCases() {
  const handlers = require('../catalog/handlers/airtable.js');
  return ['get_base_schema', 'get_field_choices', 'get_record', 'get_record_activity', 'list_records'].map(action => {
    const slug = 'airtable.' + action;
    return { slug, handler: handlers[slug], options: { airtableRead: true } };
  });
}

export function pandaExpressCohortCases() {
  const handlers = require('../catalog/handlers/pandaexpress.js');
  const restaurant = { id: '41', name: 'Fixture Restaurant', slug: 'fixture-store', isopen: true,
    canpickup: true, candeliver: 'true', distance: '1.2', vendor_extra: 'fixture-internal' };
  const product = { id: 19, name: 'Fixture Meal', cost: '8.50', basecalories: 350, images: [{ filename: 'meal.jpg' }] };
  const menu = { categories: [
    { id: 10, name: 'Meals', products: [product, { id: 20 }] },
    { id: 11, name: 'Other', products: [{ id: 21 }] }
  ], imagepath: 'https://images.example.test/' };
  const modifier = { id: 5, description: 'Size', mandatory: true, options: [
    { id: 6, name: 'Small', isdefault: true }, { id: 7, name: 'Large', cost: '1.50' }, null
  ] };
  const fixtures = {
    find_restaurants: [{ restaurants: [restaurant, null] }, { restaurants: [] }],
    get_product_modifiers: [{ optiongroups: [modifier, {}] }, { optiongroups: [] }],
    get_restaurant: [restaurant, { restaurants: [restaurant, { id: 42 }] }],
    get_restaurant_menu: [menu, { categories: [] }]
  };
  return Object.entries(fixtures).map(([action, payloads]) => {
    const slug = 'pandaexpress.' + action;
    const handler = handlers[slug];
    return { slug, handler, options: { responseDecoder: handler.responseContract.kind }, payloads };
  });
}

export function reviewedDocumentCohortCases() {
  return ['booking', 'gitlab', 'gmaps'].flatMap(app => Object.entries(require('../catalog/handlers/' + app + '.js'))
    .filter(([, handler]) => handler.documentRead)
    .map(([slug, handler]) => ({ slug, handler })));
}

export function calendlyCohortCases() {
  const handlers = require('../catalog/handlers/calendly.js');
  const eventType = { id: 37, name: 'Fixture meeting', duration: 20, profile: { name: 'Fixture host' },
    location_configurations: [{ kind: 'zoom', position: 1 }], custom_fields: [{ id: '8', required: true }] };
  const event = { id: 52, name: 'Fixture event', cancelled: false, event_type: { id: '37' },
    invitee: { name: 'Fixture guest', email: 'guest@example.invalid' } };
  const firstPage = { total_count: 2, current_page: 1, total_pages: 2, next_page: 2 };
  const secondPage = { ...firstPage, current_page: 2, next_page: null };
  const fixtures = {
    get_current_user: [{ id: '7', name: 'Fixture user', email: 'user@example.invalid', is_branded: true }, {}],
    get_event_type: [eventType, {}],
    get_organization: [{ id: 15, tier: 'teams', owner: { name: 'Fixture owner', email: 'owner@example.invalid' } }, {}],
    get_organization_statistics: [{ available_seats: '8', users: 12, occupancy_ratio: 0.6, occupancy_capacity: 20 }, {}],
    get_user_busy_times: [[{ type: 'event', start_time: '2026-06-01T18:00:00Z', end_time: '2026-06-01T18:20:00Z' }], []],
    get_user_permissions: [{ can_list_teams: true, can_manage_workflows: false }, {}],
    list_calendar_accounts: [[{ uuid: 'fixture-calendar', pull_enabled: true, calendars: [{ id: 3, write_access: true }] }], []],
    list_event_types: [
      { results: [{ event_types: [eventType] }], pagination: firstPage },
      { results: [{ event_types: [{ ...eventType, id: 38 }] }], pagination: secondPage },
      {}
    ],
    list_scheduled_events: [
      { results: [{ events: [event] }], pagination: firstPage },
      { results: [{ events: [{ ...event, id: 53 }] }], pagination: secondPage },
      {}
    ]
  };
  return Object.entries(fixtures).map(([action, payloads]) => {
    const slug = 'calendly.' + action;
    const options = { dashboardRead: 'calendly' };
    if (action === 'get_user_busy_times') options.omitEmptyQuery = ['start_time', 'end_time'];
    return { slug, handler: handlers[slug], options, payloads };
  });
}

// Priceline's site autosuggest routes answer with { searchItems: [...] }. The
// projection matches the handler: String(value || '') for text, with the first
// truthy key winning, and a finite Number(value) or 0 for coordinates. JMESPath
// cannot reproduce JavaScript's conversion of arrays and objects, so a row that
// holds one in a projected field fails the shape check instead of changing value.
function pricelineReads() {
  const coordinates = new Set(['latitude', 'longitude']);
  const read = (key, fields, rows, extra = {}) => {
    const keys = [...new Set(Object.values(fields).flat())];
    const projection = Object.fromEntries(Object.entries(fields).map(([name, sources]) => [name, () => (coordinates.has(name)
      ? numberField(sources[0])
      : textField(sources.reduceRight((fallback, source) => defaultValue(source, fallback), "''")))]));
    return {
      responseShape: envelope + " && resultCode != `500` && type(searchItems) == 'array'"
        + " && length(searchItems[?type(@) == 'object' && ("
        + keys.map(source => 'contains(`["array", "object"]`, type(' + source + '))').join(' || ') + ')]) == `0`',
      extract: '{' + key + ': ' + mapRows('searchItems', projection) + '}',
      payloads: [{ resultCode: 200, resultMessage: 'Fixture', searchItems: [...rows, {}, null, 'fixture-row'] }, { searchItems: [] }],
      ...extra
    };
  };
  const place = {
    id: ['id'], name: ['itemName', 'name'], type: ['type'], city_name: ['cityName'], state_code: ['stateCode'],
    country_code: ['countryCode'], country_name: ['countryName'], latitude: ['lat'], longitude: ['lon'],
    display_line_1: ['displayLine1'], display_line_2: ['displayLine2']
  };
  const places = [
    { id: 4321, itemName: '', name: 'Fixture City', type: 'CITY', cityName: 'Fixture City', stateCode: 'NY', countryCode: 'US',
      countryName: false, lat: '40.71', lon: -74.01, displayLine1: 'Fixture City, NY', displayLine2: null, unprojected: 'fixture-unreturned' },
    { id: 'fixture-poi', itemName: 'Fixture Landmark', name: 'Unused', type: 0, lat: true, lon: 'not-a-number', displayLine2: 1e21 }
  ];
  return {
    search_airports: read('airports', {
      id: ['id'], type: ['subType', 'type'], display_name: ['displayName'], city_name: ['cityName'], state_code: ['stateCode'],
      country_code: ['countryCode'], latitude: ['lat'], longitude: ['lon'], timezone: ['timeZoneName']
    }, [
      { id: 'JFK', subType: 'AIRPORT', type: 'Unused', displayName: 'Fixture City - Fixture Intl (JFK)', cityName: 'Fixture City',
        stateCode: 'NY', countryCode: 'US', lat: 40.64, lon: '-73.78', timeZoneName: 'America/New_York', unprojected: 'fixture-unreturned' },
      { id: 'NYC', subType: '', type: 'GDS_CITY', lat: 0, lon: null, timeZoneName: '' }
    ]),
    search_locations: read('locations', place, places),
    search_points_of_interest: read('points_of_interest', place, places, { emptyAsMissing: ['city_id', 'city_name'] })
  };
}

export function steamCohortCases() {
  const handlers = require('../catalog/handlers/steam.js');
  const price = { currency: 'USD', initial: 1999, final: 999, discount_percent: 50, final_formatted: '$9.99' };
  const game = {
    id: 620, name: 'Fixture Game', discount_percent: 50, original_price: 1999, final_price: 999, currency: 'USD',
    windows_available: true, mac_available: false, linux_available: 1, header_image: 'https://example.test/header.jpg',
    controller_support: 'full'
  };
  const category = items => ({ id: 'cat_fixture', name: 'Fixture category', items });
  const app = {
    steam_appid: 620, name: 'Fixture Game', type: 'game', short_description: 'Fixture summary',
    detailed_description: '<p>Fixture</p>', header_image: 'https://example.test/header.jpg', website: null,
    price_overview: price, is_free: false, platforms: { windows: true, mac: false, linux: true },
    genres: [{ id: '1', description: 'Action' }], categories: [{ id: 2, description: 'Single-player' }, null],
    release_date: { coming_soon: false, date: '1 Jan, 2026' }, metacritic: { score: 90, url: 'https://example.test/review' },
    pc_requirements: { minimum: 'fixture-unreturned' }
  };
  // Store responses are keyed by the requested app ID.
  const keyed = data => args => ({ [args.appid]: { success: true, data } });
  const payloads = {
    get_app_details: [keyed(app), keyed({ name: 'Fixture minimal app' })],
    get_app_user_details: [
      keyed({ is_owned: true, added_to_wishlist: false, sessionid: 'fixture-unreturned', friendsown: [
        { steamid: 'fixture-friend', persona_name: 'Fixture Friend', playtime_total: 120, playtime_twoweeks: 5 },
        { steamid: 'fixture-other', persona: 'Fixture Persona' }, null
      ] }),
      keyed({})
    ],
    get_featured: [{ large_capsules: [game], featured_win: [game, null], featured_mac: [], featured_linux: [], status: 1 }, {}],
    get_featured_categories: [{
      0: category([]), specials: category([game]), top_sellers: category([]), new_releases: category([game]),
      coming_soon: { name: 'Fixture upcoming' }, status: 1
    }, {}],
    get_popular_tags: [[{ tagid: 492, name: 'Indie' }, { tagid: '19', name: 'Action' }, null], []],
    get_user_data: [
      { rgWishlist: [620], rgOwnedApps: [400, '10'], rgOwnedPackages: [1], rgFollowedApps: [620], rgIgnoredApps: { 730: 0 },
        rgRecommendedTags: [{ tagid: 19, name: 'Action' }], nCartLineItemCount: 2, webapi_token: 'fixture-unreturned' },
      { rgWishlist: [], rgOwnedApps: [], rgOwnedPackages: [], rgFollowedApps: [], rgIgnoredApps: [], rgRecommendedTags: [],
        nCartLineItemCount: 0 },
      {}
    ],
    search_store: [
      { total: 2, items: [
        { id: 620, name: 'Fixture Game', type: 'app', price, tiny_image: 'https://example.test/tiny.jpg', metascore: '95' },
        { id: '621', name: 'Fixture DLC', type: 'dlc', metascore: '' }, null
      ] },
      { total: 0, items: [] },
      {}
    ]
  };
  return Object.entries(payloads).map(([action, values]) => ({
    slug: 'steam.' + action, handler: handlers['steam.' + action], options: { responseDecoder: 'steam-store' }, payloads: values
  }));
}

export function webflowDashboardCohortCases() {
  const handlers = require('../catalog/handlers/webflow.js');
  const unreturned = { paymentMethod: { last4: 'fixture-unreturned' }, billingAddress: 'fixture-unreturned', taxId: 'fixture-unreturned' };
  const payloads = {
    // Free-tier workspaces can answer with a null body, decoded as the free plan.
    get_workspace_billing: [
      { name: 'Fixture CMS', slug: 'fixture-cms', price: 2300, billingPeriod: 'yearly', isFree: false, ...unreturned },
      { name: '', slug: 0, price: '12', billingPeriod: null, isFree: null }, { price: true, isFree: 'true' }, {}, null
    ],
    // Entitlements are keyed by feature; the key fills in a missing feature ID or name.
    get_workspace_entitlements: [
      {
        maxSites: { feature: { id: 'fixture-max-sites', displayName: 'Fixture sites' }, hasAccess: true, entitlementLimit: 10,
          currentUsage: 3, internal: 'fixture-unreturned' },
        logicFlows: { hasAccess: 1, entitlementLimit: '5', currentUsage: null },
        emptyFeature: { feature: { id: '', displayName: '' }, hasAccess: false },
        nullFeature: { feature: null },
        blankRow: {},
        nullRow: null
      },
      {}
    ]
  };
  return Object.entries(payloads).map(([action, values]) => ({
    slug: 'webflow.' + action, handler: handlers['webflow.' + action], options: { responseDecoder: 'webflow-dashboard' }, payloads: values
  }));
}

export function datadogWebCohortCases() {
  const handlers = require('../catalog/handlers/datadog.js');
  const definition = (id, schema) => ({ id, type: 'service-definition', attributes: { schema } });
  // Each sampled query matches several definitions in a different case, so the
  // name filter and the page_size cut are both exercised.
  const services = args => ({
    data: [
      definition('fixture-1', { 'schema-version': 'v2.2', 'dd-service': 'web-' + args.query }),
      definition('fixture-2', { 'schema-version': 'v2.1', 'dd-service': 'fixture-billing' }),
      definition('fixture-3', { 'schema-version': 'v2', 'dd-service': args.query.toUpperCase() + '-api' }),
      definition('fixture-4', { 'schema-version': 'v1', info: { 'dd-service': 'legacy-' + args.query.toLowerCase() } }),
      definition('fixture-5', { 'schema-version': 'v2.2' }),
      null,
      { id: 'fixture-7', attributes: null },
      ...Array.from({ length: 6 }, (_, i) => definition('fixture-' + (8 + i), { 'dd-service': args.query + '-' + i }))
    ],
    meta: { fixture: true }
  });
  return [{
    slug: 'datadog.search_services', handler: handlers['datadog.search_services'], options: { responseDecoder: 'datadog-web' },
    payloads: [services, { data: [] }, {}, { data: { id: 'fixture-object' } }]
  }, {
    slug: 'datadog.list_metrics', handler: handlers['datadog.list_metrics'], options: { responseDecoder: 'datadog-web' }
  }, ...['datadog.search_dashboards', 'datadog.search_dashboards_advanced'].map(slug => ({
    slug, handler: handlers[slug], options: { responseDecoder: 'datadog-web' }
  }))];
}

export function ynabCohortCase() {
  const slug = 'ynab.get_current_user';
  const handler = require('../catalog/handlers/ynab.js')[slug];
  return {
    slug, handler,
    options: {
      dashboardRead: 'ynab',
      responseShape: isObject,
      extract: '{user: ' + fieldMap({ id: textField, first_name: textField, email: textField }) + '}'
    },
    payloads: [{ id: 'fixture-user', first_name: 'Fixture', email: 'fixture@example.test', internal: 'unreturned' },
      { id: 'fixture-user' }, {}]
  };
}

function writeOrCheck(slug, recipe, write) {
  const file = new URL(slug + '.json', output);
  const source = JSON.stringify(recipe, null, 2) + '\n';
  if (write) writeFileSync(file, source);
  else if (readFileSync(file, 'utf8') !== source) throw new Error(slug + ': regenerate the reviewed recipe');
}

async function main(write) {
  if (write) mkdirSync(output, { recursive: true });
  const requests = [
    ...cohortCases(), ...airtableReadCohortCases(), ...posthogSessionCohortCases(), ...mongodbSessionCohortCases(),
    ...lucidReadCohortCases(), ...consumerReadCohortCases(), ...commerceDashboardCohortCases(), ...tumblrDashboardCohortCases(), ...hack2hireCohortCases(), ...todoistCohortCases(), ...calendlyCohortCases(),
    craigslistReadCohortCase(), ynabCohortCase(),
    ...pandaExpressCohortCases(),
    ...steamCohortCases(), ...webflowDashboardCohortCases(), ...datadogWebCohortCases()
  ];
  const graphql = [...coinbaseCohortCases(), ...leetCodeCohortCases(), ...meticulousCohortCases(), ...mediumCohortCases(),
    ...mediumViewerCohortCases(), ...amplitudeCohortCases(), ...dominosGraphqlReadCohortCases(), ...newRelicCohortCases()];
  const orchestra = starbucksOrchestraCohortCases();
  const atlasProfile = 'mongodb.get_current_user';
  const marketplace = 'facebook.search_marketplace';
  const tiktokProfile = 'tiktok.get_user_profile';
  const htmlReads = [
    ...htmlReadCohortCases(), ...reviewedHtmlCohortCases(),
    { slug: atlasProfile, handler: require('../catalog/handlers/mongodb.js')[atlasProfile] },
    { slug: marketplace, handler: require('../catalog/handlers/facebook.js')[marketplace] },
    { slug: tiktokProfile, handler: require('../catalog/handlers/tiktok.js')[tiktokProfile] }
  ];
  const documentReads = reviewedDocumentCohortCases();
  const pinterestReads = pinterestReadCohortCases();
  const bitbucketSearch = 'bitbucket.search_code';
  const airbnbCohort = require('../catalog/recipe-migration.json').cohorts.find(cohort => cohort.id === 'airbnb-persisted-reads');
  const airbnbHandlers = require('../catalog/handlers/airbnb.js');
  const pageReads = pageReadCohortCases();
  const linearReads = linearReadCohortCases();
  const storefrontReads = storefrontReadCohortCases();
  const redditReads = Object.entries(require('../catalog/handlers/reddit.js'))
    .filter(([, handler]) => handler.responseContract?.kind === 'reddit-json');
  const yelpReads = Object.entries(require('../catalog/handlers/yelp.js'));
  for (const item of requests) {
    const { slug, status, recipe, reason } = item.slug === 'pandaexpress.get_restaurant'
      ? await compilePandaExpressRestaurantCandidate(item.handler)
      : await compileReadCandidate(item.slug, item.handler, item.options);
    if (status !== 'candidate') throw new Error(slug + ': ' + reason);
    writeOrCheck(slug, recipe, write);
  }
  for (const item of graphql) {
    const { slug, status, recipe, reason } = await compileGraphqlReadCandidate(item.slug, item.handler, item.options);
    if (status !== 'candidate') throw new Error(slug + ': ' + reason);
    writeOrCheck(slug, recipe, write);
  }
  for (const item of orchestra) {
    const { slug, status, recipe, reason } = await compileStarbucksOrchestraCandidate(item.slug, item.handler);
    if (status !== 'candidate') throw new Error(slug + ': ' + reason);
    writeOrCheck(slug, recipe, write);
  }
  for (const slug of airbnbCohort.operations) {
    const { status, recipe, reason } = await compileAirbnbReadCandidate(slug, airbnbHandlers[slug]);
    if (status !== 'candidate') throw new Error(slug + ': ' + reason);
    writeOrCheck(slug, recipe, write);
  }
  for (const item of pinterestReads) {
    const { slug, status, recipe, reason } = await compilePinterestReadCandidate(item.slug, item.handler, item.resource);
    if (status !== 'candidate') throw new Error(slug + ': ' + reason);
    writeOrCheck(slug, recipe, write);
  }
  for (const item of htmlReads) {
    const { slug, status, recipe, reason } = await compileHtmlReadCandidate(item.slug, item.handler);
    if (status !== 'candidate') throw new Error(slug + ': ' + reason);
    writeOrCheck(slug, recipe, write);
  }
  for (const item of documentReads) {
    const { slug, status, recipe, reason } = await compileDocumentReadCandidate(item.slug, item.handler);
    if (status !== 'candidate') throw new Error(slug + ': ' + reason);
    writeOrCheck(slug, recipe, write);
  }
  for (const item of pageReads) {
    const { slug, status, recipe, reason } = await compilePageReadCandidate(item.slug, item.handler, item.sampleArgs, item.tabOrigin);
    if (status !== 'candidate') throw new Error(slug + ': ' + reason);
    writeOrCheck(slug, recipe, write);
  }
  for (const item of linearReads) {
    const { slug, status, recipe, reason } = await compileLinearReadCandidate(item.slug, item.handler);
    if (status !== 'candidate') throw new Error(slug + ': ' + reason);
    writeOrCheck(slug, recipe, write);
  }
  const bitbucketCandidate = await compileBitbucketCodeSearchCandidate(bitbucketSearch, require('../catalog/handlers/bitbucket.js')[bitbucketSearch]);
  if (bitbucketCandidate.status !== 'candidate') throw new Error(bitbucketSearch + ': ' + bitbucketCandidate.reason);
  writeOrCheck(bitbucketSearch, bitbucketCandidate.recipe, write);
  for (const item of storefrontReads) {
    const { slug, status, recipe, reason } = await compileStorefrontReadCandidate(item.slug, item.handler);
    if (status !== 'candidate') throw new Error(slug + ': ' + reason);
    writeOrCheck(slug, recipe, write);
  }
  for (const [slug, handler] of redditReads) {
    const result = await compileRedditReadCandidate(slug, handler);
    if (result.status !== 'candidate') throw new Error(slug + ': ' + result.reason);
    writeOrCheck(slug, result.recipe, write);
  }
  for (const [slug, handler] of yelpReads) {
    const { status, recipe, reason } = await compileYelpReadCandidate(slug, handler);
    if (status !== 'candidate') throw new Error(slug + ': ' + reason);
    writeOrCheck(slug, recipe, write);
  }
  console.log('Checked ' + (storefrontReads.length + yelpReads.length + requests.length + graphql.length + orchestra.length + htmlReads.length + documentReads.length + airbnbCohort.operations.length + pageReads.length + pinterestReads.length + linearReads.length + redditReads.length + 1) + ' reviewed read recipes.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(process.argv.includes('--write'));
}
