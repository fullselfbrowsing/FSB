(function (global) {
  'use strict';

  /**
   * Terraform Cloud same-origin head.
   *
   * Terraform Cloud's vendored runtime uses the first-party relative /api/v2
   * JSON:API surface on app.terraform.io with browser session cookies. Most reads
   * execute through executeBoundSpec. State versions and plan output are read
   * inside the selected page. Write/destructive slugs are registered only as
   * guarded fail-closed handlers until live mutation-body UAT records the method,
   * path, body shape, and CSRF carrier.
   */

  var TERRAFORM_ORIGIN = 'https://app.terraform.io';
  var TERRAFORM_SERVICE = 'app.terraform.io';
  var TERRAFORM_API_BASE = TERRAFORM_ORIGIN + '/api/v2';

  var STRING = { type: 'string' };
  var BOOLEAN = { type: 'boolean' };
  var PAGE = { type: 'integer', minimum: 1, maximum: 9007199254740991 };
  var PAGE_SIZE = { type: 'integer', minimum: 1, maximum: 100 };
  var EMPTY_PARAMS = { type: 'object', properties: {}, additionalProperties: false };

  function schema(properties, required) {
    return {
      type: 'object',
      properties: properties || {},
      required: required || [],
      additionalProperties: false
    };
  }

  function withPaging(properties, required) {
    var out = {};
    var p = properties || {};
    for (var key in p) {
      if (Object.prototype.hasOwnProperty.call(p, key)) { out[key] = p[key]; }
    }
    out.page = PAGE;
    out.page_size = PAGE_SIZE;
    return schema(out, required || []);
  }

  var APPLY_ID_PARAMS = schema({ apply_id: STRING }, ['apply_id']);
  var ORGANIZATION_PARAMS = schema({ organization: STRING }, ['organization']);
  var PLAN_ID_PARAMS = schema({ plan_id: STRING }, ['plan_id']);
  var PROJECT_ID_PARAMS = schema({ project_id: STRING }, ['project_id']);
  var RUN_ID_PARAMS = schema({ run_id: STRING }, ['run_id']);
  var TEAM_ID_PARAMS = schema({ team_id: STRING }, ['team_id']);
  var VARIABLE_ID_PARAMS = schema({ variable_id: STRING }, ['variable_id']);
  var VARSET_ID_PARAMS = schema({ varset_id: STRING }, ['varset_id']);
  var WORKSPACE_ID_PARAMS = schema({ workspace_id: STRING }, ['workspace_id']);
  var ORGANIZATION_PAGING_PARAMS = withPaging({ organization: STRING }, ['organization']);
  var WORKSPACE_PAGING_PARAMS = withPaging({ workspace_id: STRING }, ['workspace_id']);
  var LIST_ORGANIZATIONS_PARAMS = withPaging({}, []);
  var LIST_WORKSPACES_PARAMS = withPaging({ organization: STRING, search: STRING }, ['organization']);

  var APPLY_RUN_PARAMS = schema({ run_id: STRING, comment: STRING }, ['run_id']);
  var CREATE_PROJECT_PARAMS = schema({ organization: STRING, name: STRING, description: STRING }, ['organization', 'name']);
  var CREATE_RUN_PARAMS = schema({
    workspace_id: STRING,
    message: STRING,
    is_destroy: BOOLEAN,
    plan_only: BOOLEAN,
    refresh_only: BOOLEAN,
    auto_apply: BOOLEAN
  }, ['workspace_id']);
  var CREATE_VARIABLE_PARAMS = schema({
    workspace_id: STRING,
    key: STRING,
    value: STRING,
    category: { type: 'string', enum: ['terraform', 'env'] },
    description: STRING,
    hcl: BOOLEAN,
    sensitive: BOOLEAN
  }, ['workspace_id', 'key', 'category']);
  var CREATE_VARIABLE_SET_PARAMS = schema({
    organization: STRING,
    name: STRING,
    description: STRING,
    global: BOOLEAN,
    priority: BOOLEAN
  }, ['organization', 'name']);
  var CREATE_WORKSPACE_PARAMS = schema({
    organization: STRING,
    name: STRING,
    description: STRING,
    project_id: STRING,
    execution_mode: STRING,
    terraform_version: STRING,
    auto_apply: BOOLEAN,
    working_directory: STRING
  }, ['organization', 'name']);
  var UPDATE_PROJECT_PARAMS = schema({ project_id: STRING, name: STRING, description: STRING }, ['project_id']);
  var UPDATE_VARIABLE_PARAMS = schema({
    variable_id: STRING,
    key: STRING,
    value: STRING,
    description: STRING,
    hcl: BOOLEAN,
    sensitive: BOOLEAN
  }, ['variable_id']);
  var UPDATE_WORKSPACE_PARAMS = schema({
    workspace_id: STRING,
    name: STRING,
    description: STRING,
    execution_mode: STRING,
    terraform_version: STRING,
    auto_apply: BOOLEAN,
    working_directory: STRING
  }, ['workspace_id']);
  var LOCK_WORKSPACE_PARAMS = schema({ workspace_id: STRING, reason: STRING }, ['workspace_id']);

  function typedRecipeError(code, extra) {
    var out = { success: false, code: code, errorCode: code, error: code };
    if (extra) {
      for (var k in extra) {
        if (Object.prototype.hasOwnProperty.call(extra, k)) { out[k] = extra[k]; }
      }
    }
    return out;
  }

  function buildQuery(pairs) {
    var parts = [];
    for (var i = 0; i < pairs.length; i++) {
      var key = pairs[i][0];
      var value = pairs[i][1];
      if (value === undefined || value === null) { continue; }
      parts.push(encodeURIComponent(key) + '=' + encodeURIComponent(String(value)));
    }
    return parts.length ? ('?' + parts.join('&')) : '';
  }

  function buildGetSpec(path, pairs) {
    return {
      url: TERRAFORM_API_BASE + path + buildQuery(pairs || []),
      method: 'GET',
      headers: {
        'Accept': 'application/vnd.api+json',
        'Content-Type': 'application/vnd.api+json'
      },
      body: null,
      query: {},
      authStrategy: 'same-origin-cookie',
      origin: TERRAFORM_ORIGIN,
      extract: '@'
    };
  }

  function looksLikeTerraformError(data) {
    return !!data && typeof data === 'object' && !Array.isArray(data)
      && (Array.isArray(data.errors)
        || typeof data.error === 'string'
        || typeof data.message === 'string');
  }

  function guardJsonApi(result, slug, kind) {
    if (!result || result.success !== true) { return result; }
    var data = result.data;
    var payload = data && typeof data === 'object' ? data.data : undefined;
    var ok = !!data && typeof data === 'object' && !Array.isArray(data)
      && !looksLikeTerraformError(data)
      && (kind === 'array' ? Array.isArray(payload) : !!payload && typeof payload === 'object' && !Array.isArray(payload));
    if (!ok) {
      return typedRecipeError('RECIPE_DOM_FALLBACK_PENDING', {
        slug: slug,
        reason: 'terraform-logged-out-or-rot',
        fellBackToDom: true
      });
    }
    return result;
  }

  function readHandler(slug, params, buildPath, buildPairs, kind) {
    return {
      tier: 'T1a',
      origin: TERRAFORM_ORIGIN,
      sideEffectClass: 'read',
      params: params,
      async handle(args, ctx) {
        if (!ctx || typeof ctx.executeBoundSpec !== 'function') {
          return typedRecipeError('RECIPE_DOM_FALLBACK_PENDING', {
            slug: slug,
            reason: 'terraform-execute-bound-spec-unavailable',
            fellBackToDom: true
          });
        }
        var a = args || {};
        var res = await ctx.executeBoundSpec(buildGetSpec(buildPath(a), buildPairs ? buildPairs(a) : []), ctx.tabId);
        return guardJsonApi(res, slug, kind);
      }
    };
  }

  function guardedWrite(slug, sideEffectClass, params, reason) {
    return {
      tier: 'T1a',
      origin: TERRAFORM_ORIGIN,
      sideEffectClass: sideEffectClass,
      params: params,
      async handle(args, ctx) {
        return typedRecipeError('RECIPE_DOM_FALLBACK_PENDING', {
          slug: slug,
          reason: reason,
          fellBackToDom: true
        });
      }
    };
  }

  function pagingPairs(a) {
    return [
      ['page[number]', a.page === undefined ? 1 : a.page],
      ['page[size]', a.page_size === undefined ? 20 : a.page_size]
    ];
  }

  function encodeSegment(value) {
    return encodeURIComponent(String(value));
  }

  // Terraform's own run page reads this redacted plan. The json-output route next to it holds secrets in
  // plain text and needs admin access. Runs in the selected tab, so it cannot use anything declared outside it.
  async function readPlanInPage(request) {
    var kit = FsbPageKit.open(request);
    var planId = kit.args.plan_id;
    if (!/^plan-[A-Za-z0-9]{1,64}$/.test(planId)) { return kit.failure('invalid-terraform-plan-id', 'RECIPE_SCHEMA_INVALID'); }

    // The provider schemas can make this a download of tens of megabytes. The MCP server stops waiting after 30 seconds.
    var response = await kit.fetchText('/api/v2/plans/' + planId + '/json-output-redacted', { timeoutMs: 25000 });
    // A signed-out tab gets 401, so an unexpected redirect does not mean that the user is signed out.
    if (response.redirected) { return kit.failure('terraform-plan-download-moved'); }
    if (response.status === 204) { return kit.failure('terraform-plan-not-finished'); }
    // Terraform answers 404 for a missing plan and for one the user may not read.
    if (response.status === 404 || response.status === 410) { return kit.failure('terraform-plan-not-found'); }
    if (response.status === 422) { return kit.failure('terraform-plan-version-unsupported'); }
    if (!response.success) { return response; }

    // The *_sensitive masks have the shape of the value, with true in place of everything sensitive.
    function hide(value, mask) {
      if (mask === true && value != null) { return '(sensitive value)'; }
      if (!mask || !value || typeof value !== 'object') { return value; }
      if (Array.isArray(value)) { return value.map(function(item, index) { return hide(item, mask[index]); }); }
      return Object.fromEntries(Object.entries(value).map(function(entry) { return [entry[0], hide(entry[1], mask[entry[0]])]; }));
    }

    function change(item) {
      if (!Array.isArray(item.actions)) { throw new TypeError('not a change'); }
      return Object.assign({}, item, {
        before: hide(item.before, item.before_sensitive), after: hide(item.after, item.after_sensitive)
      });
    }

    function resource(item) {
      if (typeof item.address !== 'string') { throw new TypeError('not a resource change'); }
      return Object.assign({}, item, { change: change(item.change) });
    }

    var data;
    try {
      var plan = JSON.parse(response.text);
      if (!/^[01]\.\d+$/.test(plan.plan_format_version)) { throw new TypeError('not a plan'); }
      // Terraform leaves out an empty part.
      data = {
        plan_format_version: plan.plan_format_version,
        resource_changes: (plan.resource_changes || []).map(resource),
        resource_drift: (plan.resource_drift || []).map(resource),
        relevant_attributes: (plan.relevant_attributes || []).map(function(item) {
          return { resource: item.resource, attribute: item.attribute };
        }),
        deferred_changes: (plan.deferred_changes || []).map(function(item) {
          return { reason: item.reason, resource_change: resource(item.resource_change) };
        }),
        action_invocations: (plan.action_invocations || []).map(function(item) {
          return Object.assign({}, item, { config_values: hide(item.config_values, item.config_sensitive) });
        }),
        output_changes: Object.fromEntries(Object.entries(plan.output_changes || {}).map(function(entry) {
          return [entry[0], change(entry[1])];
        }))
      };
    } catch (_err) {
      return kit.failure('terraform-plan-json-shape');
    }
    if (new TextEncoder().encode(JSON.stringify(data)).byteLength > 4 * 1024 * 1024) {
      return kit.failure('terraform-plan-too-large', 'RECIPE_RESPONSE_TOO_LARGE');
    }
    return { success: true, status: response.status, data: data };
  }

  var handlers = {
    'terraform.get_apply': readHandler('terraform.get_apply', APPLY_ID_PARAMS, function(a) {
      return '/applies/' + encodeSegment(a.apply_id);
    }, null, 'object'),
    'terraform.get_current_state_version': readHandler('terraform.get_current_state_version', WORKSPACE_ID_PARAMS, function(a) {
      return '/workspaces/' + encodeSegment(a.workspace_id) + '/current-state-version';
    }, null, 'object'),
    'terraform.get_current_user': readHandler('terraform.get_current_user', EMPTY_PARAMS, function() {
      return '/account/details';
    }, null, 'object'),
    'terraform.get_organization': readHandler('terraform.get_organization', ORGANIZATION_PARAMS, function(a) {
      return '/organizations/' + encodeSegment(a.organization);
    }, null, 'object'),
    'terraform.get_plan': readHandler('terraform.get_plan', PLAN_ID_PARAMS, function(a) {
      return '/plans/' + encodeSegment(a.plan_id);
    }, null, 'object'),
    'terraform.get_plan_json_output': {
      tier: 'T1a',
      origin: TERRAFORM_ORIGIN,
      sideEffectClass: 'read',
      params: PLAN_ID_PARAMS,
      boundRead: {
        requests: [
          { method: 'GET', origin: TERRAFORM_ORIGIN, path: '/api/v2/plans/*/json-output-redacted', redirect: 'follow' },
          // Terraform documents a redirect to a temporary download address for json-output. This route is expected
          // to do the same. The host is the one that serves plan logs. Neither is confirmed for this route.
          { method: 'GET', origin: 'https://archivist.terraform.io', path: '/v1/object/*', credentials: 'omit' }
        ],
        // The response also carries the schemas of every provider in the plan. The read drops them.
        maxBytes: 32 * 1024 * 1024,
        execute: function(args, ctx) { return ctx.runInPage(readPlanInPage, { args: args }); }
      },
      handle: function(args, ctx) {
        return ctx.executeBoundPageRead({
          origin: ctx.origin, namespace: 'terraform', action: 'get_plan_json_output', args: args || {}
        }, ctx.tabId);
      }
    },
    'terraform.get_project': readHandler('terraform.get_project', PROJECT_ID_PARAMS, function(a) {
      return '/projects/' + encodeSegment(a.project_id);
    }, null, 'object'),
    'terraform.get_run': readHandler('terraform.get_run', RUN_ID_PARAMS, function(a) {
      return '/runs/' + encodeSegment(a.run_id);
    }, null, 'object'),
    'terraform.get_team': readHandler('terraform.get_team', TEAM_ID_PARAMS, function(a) {
      return '/teams/' + encodeSegment(a.team_id);
    }, null, 'object'),
    'terraform.get_variable_set': readHandler('terraform.get_variable_set', VARSET_ID_PARAMS, function(a) {
      return '/varsets/' + encodeSegment(a.varset_id);
    }, null, 'object'),
    'terraform.get_workspace': readHandler('terraform.get_workspace', WORKSPACE_ID_PARAMS, function(a) {
      return '/workspaces/' + encodeSegment(a.workspace_id);
    }, null, 'object'),
    'terraform.list_organization_members': readHandler('terraform.list_organization_members', ORGANIZATION_PAGING_PARAMS, function(a) {
      return '/organizations/' + encodeSegment(a.organization) + '/organization-memberships';
    }, pagingPairs, 'array'),
    'terraform.list_organizations': readHandler('terraform.list_organizations', LIST_ORGANIZATIONS_PARAMS, function() {
      return '/organizations';
    }, pagingPairs, 'array'),
    'terraform.list_projects': readHandler('terraform.list_projects', ORGANIZATION_PAGING_PARAMS, function(a) {
      return '/organizations/' + encodeSegment(a.organization) + '/projects';
    }, pagingPairs, 'array'),
    'terraform.list_runs': readHandler('terraform.list_runs', WORKSPACE_PAGING_PARAMS, function(a) {
      return '/workspaces/' + encodeSegment(a.workspace_id) + '/runs';
    }, pagingPairs, 'array'),
    'terraform.list_state_versions': {
      tier: 'T1a',
      origin: TERRAFORM_ORIGIN,
      sideEffectClass: 'read',
      params: WORKSPACE_PAGING_PARAMS,
      async handle(args, ctx) {
        if (!ctx || typeof ctx.executeBoundPageRead !== 'function') {
          return typedRecipeError('RECIPE_DOM_FALLBACK_PENDING', {
            slug: 'terraform.list_state_versions', reason: 'terraform-page-read-primitive-unavailable', fellBackToDom: true
          });
        }
        return ctx.executeBoundPageRead({
          origin: TERRAFORM_ORIGIN, namespace: 'terraform', action: 'list_state_versions', args: args || {}
        }, ctx.tabId);
      }
    },
    'terraform.list_team_access': readHandler('terraform.list_team_access', WORKSPACE_ID_PARAMS, function() {
      return '/team-workspaces';
    }, function(a) {
      return [['filter[workspace][id]', a.workspace_id]];
    }, 'array'),
    'terraform.list_teams': readHandler('terraform.list_teams', ORGANIZATION_PAGING_PARAMS, function(a) {
      return '/organizations/' + encodeSegment(a.organization) + '/teams';
    }, pagingPairs, 'array'),
    'terraform.list_variable_sets': readHandler('terraform.list_variable_sets', ORGANIZATION_PAGING_PARAMS, function(a) {
      return '/organizations/' + encodeSegment(a.organization) + '/varsets';
    }, pagingPairs, 'array'),
    'terraform.list_workspace_variables': readHandler('terraform.list_workspace_variables', WORKSPACE_ID_PARAMS, function(a) {
      return '/workspaces/' + encodeSegment(a.workspace_id) + '/vars';
    }, null, 'array'),
    'terraform.list_workspaces': readHandler('terraform.list_workspaces', LIST_WORKSPACES_PARAMS, function(a) {
      return '/organizations/' + encodeSegment(a.organization) + '/workspaces';
    }, function(a) {
      var pairs = pagingPairs(a);
      pairs.push(['search[name]', a.search]);
      return pairs;
    }, 'array'),

    'terraform.apply_run': guardedWrite('terraform.apply_run', 'write', APPLY_RUN_PARAMS, 'unverified-terraform-apply-run-mutation'),
    'terraform.cancel_run': guardedWrite('terraform.cancel_run', 'destructive', APPLY_RUN_PARAMS, 'unverified-terraform-cancel-run-mutation'),
    'terraform.create_project': guardedWrite('terraform.create_project', 'write', CREATE_PROJECT_PARAMS, 'unverified-terraform-create-project-mutation'),
    'terraform.create_run': guardedWrite('terraform.create_run', 'write', CREATE_RUN_PARAMS, 'unverified-terraform-create-run-mutation'),
    'terraform.create_variable': guardedWrite('terraform.create_variable', 'write', CREATE_VARIABLE_PARAMS, 'unverified-terraform-create-variable-mutation'),
    'terraform.create_variable_set': guardedWrite('terraform.create_variable_set', 'write', CREATE_VARIABLE_SET_PARAMS, 'unverified-terraform-create-variable-set-mutation'),
    'terraform.create_workspace': guardedWrite('terraform.create_workspace', 'write', CREATE_WORKSPACE_PARAMS, 'unverified-terraform-create-workspace-mutation'),
    'terraform.delete_project': guardedWrite('terraform.delete_project', 'destructive', PROJECT_ID_PARAMS, 'unverified-terraform-delete-project-mutation'),
    'terraform.delete_variable': guardedWrite('terraform.delete_variable', 'destructive', VARIABLE_ID_PARAMS, 'unverified-terraform-delete-variable-mutation'),
    'terraform.delete_variable_set': guardedWrite('terraform.delete_variable_set', 'destructive', VARSET_ID_PARAMS, 'unverified-terraform-delete-variable-set-mutation'),
    'terraform.delete_workspace': guardedWrite('terraform.delete_workspace', 'destructive', WORKSPACE_ID_PARAMS, 'unverified-terraform-delete-workspace-mutation'),
    'terraform.discard_run': guardedWrite('terraform.discard_run', 'write', APPLY_RUN_PARAMS, 'unverified-terraform-discard-run-mutation'),
    'terraform.lock_workspace': guardedWrite('terraform.lock_workspace', 'write', LOCK_WORKSPACE_PARAMS, 'unverified-terraform-lock-workspace-mutation'),
    'terraform.unlock_workspace': guardedWrite('terraform.unlock_workspace', 'write', WORKSPACE_ID_PARAMS, 'unverified-terraform-unlock-workspace-mutation'),
    'terraform.update_project': guardedWrite('terraform.update_project', 'write', UPDATE_PROJECT_PARAMS, 'unverified-terraform-update-project-mutation'),
    'terraform.update_variable': guardedWrite('terraform.update_variable', 'write', UPDATE_VARIABLE_PARAMS, 'unverified-terraform-update-variable-mutation'),
    'terraform.update_workspace': guardedWrite('terraform.update_workspace', 'write', UPDATE_WORKSPACE_PARAMS, 'unverified-terraform-update-workspace-mutation')
  };

  if (typeof FsbCapabilityCatalog !== 'undefined' && FsbCapabilityCatalog
      && typeof FsbCapabilityCatalog.registerHandler === 'function') {
    for (var slug in handlers) {
      if (Object.prototype.hasOwnProperty.call(handlers, slug)) {
        FsbCapabilityCatalog.registerHandler(slug, {
          tier: 'T1a',
          handler: handlers[slug],
          origin: handlers[slug].origin,
          params: handlers[slug].params,
          descriptor: {
            slug: slug,
            service: TERRAFORM_SERVICE,
            sideEffectClass: handlers[slug].sideEffectClass,
            params: handlers[slug].params
          }
        });
      }
    }
  }

  global.FsbHandlerTerraform = handlers;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
