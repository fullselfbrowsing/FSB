(function (global) {
  'use strict';

  /**
   * AWS Console head.
   *
   * Console metadata reads use the selected AWS Management Console document. AWS service
   * APIs need a separate SigV4 bridge, so those rows stay fail-closed until that
   * bridge is explicitly reviewed.
   */

  var AWS_ORIGIN = 'https://console.aws.amazon.com';
  var AWS_SERVICE = 'console.aws.amazon.com';
  var INT_LIMIT = 9007199254740991;

  var EMPTY_PARAMS = schema({}, []);
  var INSTANCE_ID_PARAMS = schema({
    instance_id: { type: 'string', minLength: 1, description: 'EC2 instance ID' }
  }, ['instance_id']);
  var FUNCTION_NAME_PARAMS = schema({
    function_name: { type: 'string', minLength: 1, description: 'Function name or ARN' }
  }, ['function_name']);
  var INVOKE_FUNCTION_PARAMS = schema({
    function_name: { type: 'string', minLength: 1, description: 'Function name or ARN' },
    payload: { type: 'string', description: 'JSON payload to pass to the function' },
    invocation_type: {
      type: 'string',
      enum: ['RequestResponse', 'Event', 'DryRun'],
      description: 'Lambda invocation type'
    }
  }, ['function_name']);
  var LIST_ALARMS_PARAMS = schema({
    state_value: {
      type: 'string',
      enum: ['OK', 'ALARM', 'INSUFFICIENT_DATA'],
      description: 'Filter by alarm state'
    },
    max_records: integerSchema('Maximum alarms to return', 1, 100)
  }, []);
  var LIST_FUNCTIONS_PARAMS = schema({
    max_items: integerSchema('Maximum functions to return', 1, 50),
    marker: { type: 'string', description: 'Pagination marker from a previous response' }
  }, []);
  var IAM_LIST_PARAMS = schema({
    max_items: integerSchema('Maximum items to return', 1, 1000),
    path_prefix: { type: 'string', description: 'Filter by path prefix' }
  }, []);
  var LIST_INSTANCES_PARAMS = schema({
    instance_ids: { type: 'array', items: { type: 'string' }, description: 'Filter by instance IDs' },
    max_results: integerSchema('Maximum instances to return', 5, 1000)
  }, []);
  var LIST_LOG_GROUPS_PARAMS = schema({
    prefix: { type: 'string', description: 'Filter by log group name prefix' },
    limit: integerSchema('Maximum log groups to return', 1, 50)
  }, []);
  var LIST_SECURITY_GROUPS_PARAMS = schema({
    max_results: integerSchema('Maximum results', 5, 1000)
  }, []);
  var LIST_SUBNETS_PARAMS = schema({
    vpc_id: { type: 'string', description: 'Filter by VPC ID' }
  }, []);

  function schema(properties, required) {
    var out = {
      type: 'object',
      properties: properties || {},
      additionalProperties: false
    };
    if (required && required.length) { out.required = required; }
    return out;
  }

  function integerSchema(description, min, max) {
    return {
      type: 'integer',
      minimum: min === undefined ? -INT_LIMIT : min,
      maximum: max === undefined ? INT_LIMIT : max,
      description: description
    };
  }

  function typedRecipeError(code, extra) {
    var out = { success: false, code: code, errorCode: code, error: code };
    if (extra) {
      for (var k in extra) {
        if (Object.prototype.hasOwnProperty.call(extra, k)) { out[k] = extra[k]; }
      }
    }
    return out;
  }

  function fallback(slug, reason) {
    return typedRecipeError('RECIPE_DOM_FALLBACK_PENDING', {
      slug: slug,
      reason: reason,
      fellBackToDom: true
    });
  }

  function matchesConsoleOrigin(origin) {
    return typeof origin === 'string'
      && /^https:\/\/(?:(?:global|[a-z]{2}(?:-[a-z][a-z0-9]*)+-\d+)\.)?console\.aws\.amazon\.com$/.test(origin);
  }

  function consoleMetadataRead(action) {
    return {
      tier: 'T1a',
      origin: AWS_ORIGIN,
      sideEffectClass: 'read',
      params: EMPTY_PARAMS,
      matchesConsoleOrigin: matchesConsoleOrigin,
      async handle(args, ctx) {
        if (typeof ctx?.executeBoundPageRead !== 'function') {
          return fallback('aws.' + action, 'aws-page-read-primitive-unavailable');
        }
        var origin = ctx.origin ?? AWS_ORIGIN;
        if (!matchesConsoleOrigin(origin)) {
          return typedRecipeError('RECIPE_ORIGIN_MISMATCH', { reason: 'aws-console-origin' });
        }
        return ctx.executeBoundPageRead({ origin: origin, namespace: 'aws', action: action, args: args }, ctx.tabId);
      }
    };
  }

  function sigv4BridgePending(slug, params) {
    return {
      tier: 'T1a',
      origin: AWS_ORIGIN,
      sideEffectClass: 'read',
      params: params,
      async handle() {
        return fallback(slug, 'aws-sigv4-bridge-unapproved');
      }
    };
  }

  function guarded(slug, params, reason) {
    return {
      tier: 'T1a',
      origin: AWS_ORIGIN,
      sideEffectClass: 'write',
      params: params,
      async handle() {
        return fallback(slug, reason);
      }
    };
  }

  var handlers = {
    'aws.describe_instance': sigv4BridgePending('aws.describe_instance', INSTANCE_ID_PARAMS),
    'aws.get_current_user': consoleMetadataRead('get_current_user'),
    'aws.get_function': sigv4BridgePending('aws.get_function', FUNCTION_NAME_PARAMS),
    'aws.invoke_function': guarded('aws.invoke_function', INVOKE_FUNCTION_PARAMS, 'unverified-aws-lambda-invoke-mutation'),
    'aws.list_alarms': sigv4BridgePending('aws.list_alarms', LIST_ALARMS_PARAMS),
    'aws.list_functions': sigv4BridgePending('aws.list_functions', LIST_FUNCTIONS_PARAMS),
    'aws.list_iam_roles': sigv4BridgePending('aws.list_iam_roles', IAM_LIST_PARAMS),
    'aws.list_iam_users': sigv4BridgePending('aws.list_iam_users', IAM_LIST_PARAMS),
    'aws.list_instances': sigv4BridgePending('aws.list_instances', LIST_INSTANCES_PARAMS),
    'aws.list_log_groups': sigv4BridgePending('aws.list_log_groups', LIST_LOG_GROUPS_PARAMS),
    'aws.list_regions': consoleMetadataRead('list_regions'),
    'aws.list_security_groups': sigv4BridgePending('aws.list_security_groups', LIST_SECURITY_GROUPS_PARAMS),
    'aws.list_subnets': sigv4BridgePending('aws.list_subnets', LIST_SUBNETS_PARAMS),
    'aws.list_vpcs': sigv4BridgePending('aws.list_vpcs', EMPTY_PARAMS),
    'aws.start_instance': guarded('aws.start_instance', INSTANCE_ID_PARAMS, 'unverified-aws-ec2-start-instance-mutation'),
    'aws.stop_instance': guarded('aws.stop_instance', INSTANCE_ID_PARAMS, 'unverified-aws-ec2-stop-instance-mutation')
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
            service: AWS_SERVICE,
            sideEffectClass: handlers[slug].sideEffectClass,
            params: handlers[slug].params
          }
        });
      }
    }
  }

  global.FsbHandlerAws = handlers;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
