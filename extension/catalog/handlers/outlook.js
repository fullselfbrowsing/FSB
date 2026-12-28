(function (global) {
  'use strict';

  /**
   * Outlook mail and calendar reads.
   *
   * Each read runs in the selected Outlook page, which finds an access token in its own
   * MSAL cache for the account that is active there. Writes remain guarded until their
   * requests have been verified in a signed-in browser.
   */

  var OUTLOOK_ORIGIN = 'https://outlook.cloud.microsoft';
  var OUTLOOK_SERVICE = 'outlook.cloud.microsoft';
  // Work accounts often get a Graph token without mail or calendar permissions beside an Outlook REST token
  // that has them. Both APIs serve the same routes and item IDs. REST spells its names in PascalCase.
  var GRAPH = { origin: 'https://graph.microsoft.com', base: '/v1.0' };
  var OUTLOOK_REST = { origin: 'https://outlook.office.com', base: '/api/v2.0' };
  var FALLBACK_CODE = 'RECIPE_DOM_FALLBACK_PENDING';
  var INT_LIMIT = 9007199254740991;

  function schema(properties, required) {
    var out = {
      type: 'object',
      properties: properties || {},
      additionalProperties: false
    };
    if (required && required.length) { out.required = required; }
    return out;
  }

  function stringField(description) {
    var out = { type: 'string' };
    if (description) { out.description = description; }
    return out;
  }

  function intField(description, min, max) {
    var out = {
      type: 'integer',
      minimum: min === undefined ? -INT_LIMIT : min,
      maximum: max === undefined ? INT_LIMIT : max
    };
    if (description) { out.description = description; }
    return out;
  }

  function boolField(description) {
    var out = { type: 'boolean' };
    if (description) { out.description = description; }
    return out;
  }

  function stringArray(description) {
    return {
      type: 'array',
      items: { type: 'string' },
      minItems: 1,
      description: description
    };
  }

  var EMPTY_PARAMS = schema({});
  var MESSAGE_ID_PARAMS = schema({ message_id: stringField('Outlook message ID') }, ['message_id']);
  var ATTACHMENT_PARAMS = schema({
    message_id: stringField('Outlook message ID'),
    attachment_id: stringField('Attachment ID')
  }, ['message_id', 'attachment_id']);
  var LIST_MESSAGES_PARAMS = schema({
    folder_id: stringField('Mail folder ID or well-known name'),
    limit: intField('Maximum messages to return', 1, 50),
    skip: intField('Messages to skip for pagination', 0),
    filter: stringField('OData filter expression')
  });
  var SEARCH_MESSAGES_PARAMS = schema({
    query: stringField('KQL search query'),
    limit: intField('Maximum messages to return', 1, 50)
  }, ['query']);
  var LIST_FOLDERS_PARAMS = schema({
    parent_folder_id: stringField('Parent mail folder ID'),
    include_hidden: boolField('Include hidden folders')
  });
  var CALENDAR_ITEM_PARAMS = schema({
    event_id: stringField('Calendar event ID'),
    time_zone: stringField('Time zone for returned start/end times')
  }, ['event_id']);
  var LIST_EVENTS_PARAMS = schema({
    calendar_id: stringField('Calendar ID'),
    limit: intField('Maximum events to return', 1, 50),
    skip: intField('Events to skip for pagination', 0),
    filter: stringField('OData filter expression'),
    time_zone: stringField('Time zone for returned start/end times')
  });
  var CALENDAR_VIEW_PARAMS = schema({
    start: stringField('Range start as ISO 8601'),
    end: stringField('Range end as ISO 8601'),
    calendar_id: stringField('Calendar ID'),
    limit: intField('Maximum occurrences to return', 1, 100),
    time_zone: stringField('Time zone for returned start/end times')
  }, ['start', 'end']);
  var MAIL_COMPOSE_PARAMS = schema({
    to: stringArray('Recipient email addresses'),
    subject: stringField('Email subject'),
    body: stringField('Email body'),
    body_type: { type: 'string', enum: ['text', 'html'] },
    cc: stringArray('CC recipient email addresses'),
    bcc: stringArray('BCC recipient email addresses'),
    importance: { type: 'string', enum: ['low', 'normal', 'high'] },
    save_to_sent: boolField('Save sent message to Sent Items')
  }, ['to', 'subject', 'body']);
  var FORWARD_PARAMS = schema({
    message_id: stringField('Message ID to forward'),
    to: stringArray('Recipient email addresses'),
    comment: stringField('Optional forward comment')
  }, ['message_id', 'to']);
  var REPLY_PARAMS = schema({
    message_id: stringField('Message ID to reply to'),
    body: stringField('Reply body'),
    body_type: { type: 'string', enum: ['text', 'html'] },
    reply_all: boolField('Reply to all recipients')
  }, ['message_id', 'body']);
  var MOVE_MESSAGE_PARAMS = schema({
    message_id: stringField('Message ID to move'),
    destination_folder_id: stringField('Destination folder ID or well-known name')
  }, ['message_id', 'destination_folder_id']);
  var UPDATE_MESSAGE_PARAMS = schema({
    message_id: stringField('Message ID to update'),
    is_read: boolField('Mark as read or unread'),
    importance: { type: 'string', enum: ['low', 'normal', 'high'] },
    categories: stringArray('Message categories'),
    flag_status: { type: 'string', enum: ['notFlagged', 'flagged', 'complete'] }
  }, ['message_id']);
  var EVENT_WRITE_PARAMS = schema({
    event_id: stringField('Event ID'),
    subject: stringField('Event subject'),
    start: stringField('Start datetime'),
    end: stringField('End datetime'),
    time_zone: stringField('Time zone'),
    body: stringField('Event body'),
    body_type: { type: 'string', enum: ['text', 'html'] },
    location: stringField('Location display name'),
    attendees: { type: 'array', items: { type: 'object' } },
    is_all_day: boolField('Whether this is an all-day event'),
    is_online_meeting: boolField('Attach online meeting details'),
    importance: { type: 'string', enum: ['low', 'normal', 'high'] },
    show_as: { type: 'string', enum: ['free', 'tentative', 'busy', 'oof', 'workingElsewhere'] },
    reminder_minutes_before_start: intField('Reminder lead time in minutes', 0),
    calendar_id: stringField('Calendar ID')
  });
  var DELETE_EVENT_PARAMS = schema({
    event_id: stringField('Event ID'),
    cancellation_message: stringField('Optional cancellation message')
  }, ['event_id']);
  var RESPOND_EVENT_PARAMS = schema({
    event_id: stringField('Event ID'),
    response: { type: 'string', enum: ['accept', 'decline', 'tentative'] },
    comment: stringField('Optional response comment'),
    send_response: boolField('Send response to the organizer')
  }, ['event_id', 'response']);
  var GET_SCHEDULE_PARAMS = schema({
    schedules: stringArray('People or rooms to look up'),
    start: stringField('Window start datetime'),
    end: stringField('Window end datetime'),
    time_zone: stringField('Time zone'),
    interval_minutes: intField('Availability granularity in minutes', 5, 1440)
  }, ['schedules', 'start', 'end']);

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
    return typedRecipeError(FALLBACK_CODE, {
      slug: slug,
      reason: reason,
      fellBackToDom: true
    });
  }

  function appendQuery(parts, key, value) {
    if (value === undefined || value === null || value === '') { return; }
    parts.push(encodeURIComponent(key) + '=' + encodeURIComponent(String(value)));
  }

  function buildQuery(pairs) {
    var parts = [];
    for (var i = 0; i < (pairs || []).length; i++) {
      appendQuery(parts, pairs[i][0], pairs[i][1]);
    }
    return parts.length ? '?' + parts.join('&') : '';
  }

  var ID_ARGUMENTS = ['message_id', 'attachment_id', 'event_id', 'calendar_id', 'folder_id', 'parent_folder_id'];

  // Returns the reason why an argument cannot be sent, or an empty string.
  function argumentProblem(args, required) {
    function given(name) { return !!args[name] || required.includes(name); }
    // Exchange IDs are base64. Folder names such as Inbox fit the same pattern.
    if (ID_ARGUMENTS.some(function (name) { return given(name) && !/^[\w+\/=-]+$/.test(args[name]); })) { return 'outlook-invalid-id'; }
    if (given('query') && !args.query.trim()) { return 'outlook-empty-query'; }
    if (['start', 'end'].some(function (name) {
      return given(name) && (isNaN(Date.parse(args[name])) || !/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)?$/.test(args[name]));
    })) { return 'outlook-invalid-date-time'; }
    // Names such as "Central Standard Time (Mexico)", "UTC+12" and "America/New_York". The value goes into a quoted header.
    return given('time_zone') && !/^[\w .+()\/:-]+$/.test(args.time_zone) ? 'outlook-invalid-time-zone' : '';
  }

  // Runs in the selected page and declares everything it uses, so the access token stays there.
  async function readMailboxInPage(request) {
    var kit = globalThis.FsbPageKit.open(request);
    var session;
    var failed;
    var call;
    for (var scopes of [request.scopes, ['.default']]) {
      for (call of request.calls) {
        session = await kit.microsoftToken({
          resource: call.resource,
          anyScope: scopes,
          clientIds: ['9199bf20-a13f-4107-85dc-02114787ef48', '2821b473-fe24-4c86-ba16-62834d6e80c3']
        });
        if (session.success) { break; }
        if (!failed || session.reason === 'microsoft-token-expired') { failed = session; }
      }
      if (session.success || failed.reason !== 'microsoft-token-missing') { break; }
      // The cache can list a token only as .default, which does not say what the token permits. That is the last
      // resort, on REST first, because a work account's Graph token often lacks mail and calendar permissions.
      request.calls.reverse();
    }
    if (!session.success) { return failed; }
    // /mail/<address>/ shows another mailbox and /mail/1/ a second account, while /me is always the token's own mailbox.
    var shown = (location.pathname.split('/')[2] || '').replace(/%40/, '@').toLowerCase();
    if (/^[1-9]\d*$/.test(shown) || (shown.includes('@') && shown !== session.account.username.toLowerCase())) {
      return kit.failure('outlook-other-mailbox-open');
    }
    var headers = { Authorization: 'Bearer ' + session.token };
    if (request.timeZone) { headers.Prefer = 'outlook.timezone="' + request.timeZone + '"'; }
    return kit.fetchJson(call.url, { headers: headers, timeoutMs: 30000 });
  }

  function lowerFirst(text) { return text.charAt(0).toLowerCase() + text.slice(1); }

  function upperFirst(text) { return text.charAt(0).toUpperCase() + text.slice(1); }

  // REST names become Graph names. Graph names stay as they are.
  function withGraphNames(value) {
    if (Array.isArray(value)) { return value.map(withGraphNames); }
    if (!value || typeof value !== 'object') { return value; }
    return Object.fromEntries(Object.entries(value).map(function (entry) { return [lowerFirst(entry[0]), withGraphNames(entry[1])]; }));
  }

  // The projections below return their result, or the reason why the response is not the one that was asked for.
  function listOf(data, key, map) {
    if (!data || !Array.isArray(data.value) || !data.value.every(function (row) { return row && typeof row.id === 'string'; })) {
      return 'outlook-response-shape';
    }
    var out = {};
    out[key] = data.value.map(map);
    if (data['@odata.count'] !== undefined) { out.total_count = data['@odata.count']; }
    out.has_more = !!data['@odata.nextLink'];
    return out;
  }

  function itemOf(data, id, map) {
    if (!data || typeof data.id !== 'string') { return 'outlook-response-shape'; }
    return data.id === id ? map(data) : 'outlook-item-mismatch';
  }

  function emailAddresses(list) {
    return (Array.isArray(list) ? list : []).map(mapEmailAddress);
  }

  function mapEmailAddress(e) {
    var addr = e && e.emailAddress ? e.emailAddress : {};
    return { name: addr.name || '', address: addr.address || '' };
  }

  function mapUser(data) {
    return { user: {
      id: data.id || '',
      display_name: data.displayName || '',
      email: data.mail || data.userPrincipalName || ''
    } };
  }

  function mapMessageSummary(message) {
    message = message || {};
    return {
      id: message.id || '',
      subject: message.subject || '(no subject)',
      from: mapEmailAddress(message.from || {}),
      to: emailAddresses(message.toRecipients),
      received_at: message.receivedDateTime || '',
      is_read: message.isRead === true,
      has_attachments: message.hasAttachments === true,
      importance: lowerFirst(message.importance || 'normal'),
      preview: message.bodyPreview || ''
    };
  }

  function mapMessageDetail(message) {
    message = message || {};
    var body = message.body || {};
    var flag = message.flag || {};
    var summary = mapMessageSummary(message);
    summary.cc = emailAddresses(message.ccRecipients);
    summary.bcc = emailAddresses(message.bccRecipients);
    summary.body_type = (body.contentType || 'text').toLowerCase();
    summary.body = body.content || '';
    summary.web_link = message.webLink || '';
    summary.conversation_id = message.conversationId || '';
    summary.categories = Array.isArray(message.categories) ? message.categories : [];
    summary.flag_status = lowerFirst(flag.flagStatus || 'notFlagged');
    return summary;
  }

  function mapFolder(folder) {
    folder = folder || {};
    return {
      id: folder.id || '',
      display_name: folder.displayName || '',
      parent_folder_id: folder.parentFolderId || '',
      child_folder_count: folder.childFolderCount || 0,
      unread_count: folder.unreadItemCount || 0,
      total_count: folder.totalItemCount || 0
    };
  }

  function mapAttachment(attachment) {
    attachment = attachment || {};
    return {
      id: attachment.id || '',
      name: attachment.name || '',
      content_type: attachment.contentType || '',
      size: attachment.size || 0,
      is_inline: attachment.isInline === true
    };
  }

  function decodeTextBase64(contentBytes) {
    return new TextDecoder().decode(Uint8Array.from(atob(contentBytes), function (char) { return char.charCodeAt(0); }));
  }

  function isTextAttachment(name, contentType) {
    var n = String(name || '').toLowerCase();
    var c = String(contentType || '').toLowerCase();
    return c.indexOf('text/') === 0
      || c.indexOf('+json') !== -1
      || c.indexOf('+xml') !== -1
      || c === 'application/json'
      || c === 'application/xml'
      || c === 'application/csv'
      || c === 'application/javascript'
      || c === 'application/yaml'
      || /\.(csv|json|xml|txt|md|html?|ya?ml|js|ts|py|sh)$/.test(n);
  }

  function mapAttachmentContent(attachment) {
    // An attached message, event or cloud file link has no bytes of its own.
    if (typeof attachment.contentBytes !== 'string') { return 'outlook-attachment-is-not-a-file'; }
    var name = attachment.name || '';
    var contentType = attachment.contentType || 'application/octet-stream';
    var text = isTextAttachment(name, contentType);
    return {
      name: name,
      content_type: contentType,
      size: attachment.size || 0,
      encoding: text ? 'text' : 'base64',
      content: text ? decodeTextBase64(attachment.contentBytes) : attachment.contentBytes
    };
  }

  function mapDateTimeZone(value) {
    value = value || {};
    return { date_time: value.dateTime || '', time_zone: value.timeZone || '' };
  }

  function mapAttendee(attendee) {
    attendee = attendee || {};
    var status = attendee.status || {};
    var email = mapEmailAddress(attendee);
    return {
      name: email.name,
      address: email.address,
      type: lowerFirst(attendee.type || 'required'),
      response: lowerFirst(status.response || 'none')
    };
  }

  function mapCalendar(calendar) {
    calendar = calendar || {};
    var owner = calendar.owner || {};
    var out = {
      id: calendar.id || '',
      name: calendar.name || '',
      color: lowerFirst(calendar.color || 'auto'),
      hex_color: calendar.hexColor || '',
      can_edit: calendar.canEdit === true,
      can_share: calendar.canShare === true,
      can_view_private_items: calendar.canViewPrivateItems === true,
      owner: { name: owner.name || '', address: owner.address || '' }
    };
    // The REST reference does not list this field. Without it, the default calendar is unknown.
    if (typeof calendar.isDefaultCalendar === 'boolean') { out.is_default = calendar.isDefaultCalendar; }
    return out;
  }

  function mapEventSummary(event) {
    event = event || {};
    var location = event.location || {};
    var meeting = event.onlineMeeting || {};
    var response = event.responseStatus || {};
    var out = {
      id: event.id || '',
      subject: event.subject || '(no subject)',
      start: mapDateTimeZone(event.start),
      end: mapDateTimeZone(event.end),
      is_all_day: event.isAllDay === true,
      location: location.displayName || '',
      organizer: mapEmailAddress(event.organizer || {}),
      is_cancelled: event.isCancelled === true,
      show_as: lowerFirst(event.showAs || 'unknown'),
      type: lowerFirst(event.type || 'singleInstance'),
      response_status: lowerFirst(response.response || 'none'),
      web_link: event.webLink || '',
      preview: event.bodyPreview || ''
    };
    // The REST reference does not list this field, although the $metadata of the service does. Without it, the answer is unknown.
    if (typeof event.isOnlineMeeting === 'boolean') {
      out.is_online_meeting = event.isOnlineMeeting;
      out.online_meeting_url = meeting.joinUrl || '';
    }
    return out;
  }

  function mapEventDetail(event) {
    event = event || {};
    var body = event.body || {};
    var summary = mapEventSummary(event);
    summary.body_type = (body.contentType || 'text').toLowerCase();
    summary.body = body.content || '';
    summary.attendees = (Array.isArray(event.attendees) ? event.attendees : []).map(mapAttendee);
    summary.importance = lowerFirst(event.importance || 'normal');
    summary.sensitivity = lowerFirst(event.sensitivity || 'normal');
    summary.categories = Array.isArray(event.categories) ? event.categories : [];
    summary.is_reminder_on = event.isReminderOn === true;
    summary.reminder_minutes_before_start = event.reminderMinutesBeforeStart || 0;
    summary.has_attachments = event.hasAttachments === true;
    summary.response_requested = event.responseRequested === true;
    summary.series_master_id = event.seriesMasterId || '';
    // Only the series master holds the recurrence itself.
    summary.is_recurring = !!event.recurrence || summary.type !== 'singleInstance';
    summary.created_at = event.createdDateTime || '';
    summary.last_modified_at = event.lastModifiedDateTime || '';
    return summary;
  }

  // read: { scopes, paths, graphOnly, request(args), project(data, args) }. request returns the path, the Graph fields,
  // further query parameters and restFields, which makes the REST request select those fields too.
  function mailboxRead(action, params, read) {
    var apis = read.graphOnly ? [GRAPH] : [GRAPH, OUTLOOK_REST];
    return {
      tier: 'T1a',
      origin: OUTLOOK_ORIGIN,
      sideEffectClass: 'read',
      params: params,
      boundRead: {
        requests: apis.flatMap(function (api) {
          return read.paths.map(function (path) { return { method: 'GET', origin: api.origin, path: api.base + path }; });
        }),
        async execute(args, ctx) {
          var problem = argumentProblem(args, params.required || []);
          if (problem) { return ctx.failure(problem, 'RECIPE_SCHEMA_INVALID'); }
          // Exchange Web Services IDs have / and + where Graph and REST IDs have - and _, as in convertToRestId of Office.js.
          args = Object.assign({}, args);
          ID_ARGUMENTS.forEach(function (name) {
            if (args[name]) { args[name] = args[name].replace(/\//g, '-').replace(/\+/g, '_'); }
          });
          var wanted = read.request(args);
          var response = await ctx.runInPage(readMailboxInPage, {
            scopes: read.scopes,
            timeZone: args.time_zone,
            calls: apis.map(function (api) {
              var fields = api === GRAPH ? wanted.fields : wanted.restFields && wanted.fields.split(',').map(upperFirst).join(',');
              return { resource: api.origin, url: api.origin + api.base + wanted.path + buildQuery([['$select', fields]].concat(wanted.query || [])) };
            })
          });
          if (!response.success) {
            // Passed on, a 410 for one deleted item would retire the read for the whole session.
            return (response.status === 404 || response.status === 410) && ID_ARGUMENTS.some(function (name) { return args[name]; })
              ? ctx.failure('outlook-item-not-found', 'RECIPE_HTTP_NOT_FOUND') : response;
          }
          var data = read.project(withGraphNames(response.data), args);
          return typeof data === 'string' ? ctx.failure(data) : { success: true, status: response.status, data: data };
        }
      },
      handle: function (args, ctx) {
        return ctx.executeBoundPageRead({ origin: ctx.origin, namespace: 'outlook', action: action, args: args || {} }, ctx.tabId);
      }
    };
  }

  function calendarPath(args) {
    return '/me' + (args.calendar_id ? '/calendars/' + encodeURIComponent(args.calendar_id) : '');
  }

  function fallbackRead(slug, params, reason) {
    return {
      tier: 'T1a',
      origin: OUTLOOK_ORIGIN,
      sideEffectClass: 'read',
      params: params || EMPTY_PARAMS,
      async handle() {
        return fallback(slug, reason);
      }
    };
  }

  function guarded(slug, sideEffectClass, params, reason) {
    return {
      tier: 'T1a',
      origin: OUTLOOK_ORIGIN,
      sideEffectClass: sideEffectClass,
      params: params,
      async handle() {
        return fallback(slug, reason || 'unverified-outlook-mutation');
      }
    };
  }

  var MAIL_SCOPES = ['Mail.Read', 'Mail.ReadWrite'];
  var CALENDAR_SCOPES = ['Calendars.Read', 'Calendars.ReadWrite'];
  var MESSAGE_SUMMARY_FIELDS = 'id,subject,from,toRecipients,receivedDateTime,isRead,hasAttachments,importance,bodyPreview';
  var MESSAGE_DETAIL_FIELDS = MESSAGE_SUMMARY_FIELDS + ',ccRecipients,bccRecipients,body,webLink,conversationId,categories,flag';
  var EVENT_SUMMARY_FIELDS = 'id,subject,bodyPreview,start,end,isAllDay,location,organizer,isCancelled,isOnlineMeeting,onlineMeeting,showAs,type,responseStatus,webLink';
  var EVENT_DETAIL_FIELDS = EVENT_SUMMARY_FIELDS + ',body,attendees,importance,sensitivity,categories,isReminderOn,reminderMinutesBeforeStart,hasAttachments,responseRequested,seriesMasterId,recurrence,createdDateTime,lastModifiedDateTime';

  var handlers = {
    'outlook.get_current_user': mailboxRead('get_current_user', EMPTY_PARAMS, {
      scopes: ['User.Read', 'User.ReadWrite', 'User.Read.All', 'User.ReadWrite.All'],
      paths: ['/me'],
      graphOnly: true,
      request: function () { return { path: '/me', fields: 'id,displayName,mail,userPrincipalName' }; },
      project: function (data) { return data && typeof data.id === 'string' ? mapUser(data) : 'outlook-response-shape'; }
    }),
    'outlook.get_message': mailboxRead('get_message', MESSAGE_ID_PARAMS, {
      scopes: MAIL_SCOPES,
      paths: ['/me/messages/*'],
      request: function (args) { return { path: '/me/messages/' + encodeURIComponent(args.message_id), fields: MESSAGE_DETAIL_FIELDS }; },
      project: function (data, args) {
        return itemOf(data, args.message_id, function (message) { return { message: mapMessageDetail(message) }; });
      }
    }),
    'outlook.list_messages': mailboxRead('list_messages', LIST_MESSAGES_PARAMS, {
      scopes: MAIL_SCOPES,
      paths: ['/me/mailFolders/*/messages'],
      request: function (args) {
        return {
          path: '/me/mailFolders/' + encodeURIComponent(args.folder_id || 'Inbox') + '/messages',
          fields: MESSAGE_SUMMARY_FIELDS,
          restFields: true,
          query: [
            // Graph rejects a filter that does not start with the property the list is sorted by.
            ['$filter', args.filter && 'receivedDateTime ge 1900-01-01T00:00:00Z and (' + args.filter + ')'],
            ['$orderby', 'receivedDateTime desc'],
            ['$top', args.limit || 10],
            ['$skip', args.skip],
            ['$count', true]
          ]
        };
      },
      project: function (data) { return listOf(data, 'messages', mapMessageSummary); }
    }),
    'outlook.search_messages': mailboxRead('search_messages', SEARCH_MESSAGES_PARAMS, {
      scopes: MAIL_SCOPES,
      paths: ['/me/messages'],
      request: function (args) {
        return {
          path: '/me/messages',
          fields: MESSAGE_SUMMARY_FIELDS,
          restFields: true,
          // Graph documents this escaping for directory searches only. For messages it is unconfirmed.
          query: [['$search', '"' + args.query.replace(/[\\"]/g, '\\$&') + '"'], ['$top', args.limit || 10]]
        };
      },
      project: function (data) { return listOf(data, 'messages', mapMessageSummary); }
    }),
    'outlook.list_folders': mailboxRead('list_folders', LIST_FOLDERS_PARAMS, {
      scopes: ['Mail.ReadBasic'].concat(MAIL_SCOPES),
      paths: ['/me/mailFolders', '/me/mailFolders/*/childFolders'],
      request: function (args) {
        return {
          path: '/me/mailFolders' + (args.parent_folder_id ? '/' + encodeURIComponent(args.parent_folder_id) + '/childFolders' : ''),
          fields: 'id,displayName,parentFolderId,childFolderCount,unreadItemCount,totalItemCount',
          restFields: true,
          query: [['$top', 50], ['includeHiddenFolders', args.include_hidden || undefined]]
        };
      },
      project: function (data) { return listOf(data, 'folders', mapFolder); }
    }),
    'outlook.list_attachments': mailboxRead('list_attachments', MESSAGE_ID_PARAMS, {
      scopes: MAIL_SCOPES,
      paths: ['/me/messages/*/attachments'],
      request: function (args) {
        return {
          path: '/me/messages/' + encodeURIComponent(args.message_id) + '/attachments',
          fields: 'id,name,contentType,size,isInline',
          restFields: true
        };
      },
      project: function (data) { return listOf(data, 'attachments', mapAttachment); }
    }),
    'outlook.get_attachment_content': mailboxRead('get_attachment_content', ATTACHMENT_PARAMS, {
      scopes: MAIL_SCOPES,
      paths: ['/me/messages/*/attachments/*'],
      // Only file attachments have contentBytes, so it cannot be selected on an attachment of unknown type.
      request: function (args) {
        return { path: '/me/messages/' + encodeURIComponent(args.message_id) + '/attachments/' + encodeURIComponent(args.attachment_id) };
      },
      project: function (data, args) { return itemOf(data, args.attachment_id, mapAttachmentContent); }
    }),
    'outlook.download_attachment': fallbackRead(
      'outlook.download_attachment',
      ATTACHMENT_PARAMS,
      'outlook-browser-download-primitive-unavailable'
    ),
    'outlook.list_calendars': mailboxRead('list_calendars', EMPTY_PARAMS, {
      scopes: ['Calendars.ReadBasic', 'Calendars.Read.Shared'].concat(CALENDAR_SCOPES),
      paths: ['/me/calendars'],
      request: function () {
        return {
          path: '/me/calendars',
          fields: 'id,name,color,hexColor,isDefaultCalendar,canEdit,canShare,canViewPrivateItems,owner',
          query: [['$top', 50]]
        };
      },
      project: function (data) { return listOf(data, 'calendars', mapCalendar); }
    }),
    'outlook.list_events': mailboxRead('list_events', LIST_EVENTS_PARAMS, {
      scopes: CALENDAR_SCOPES,
      paths: ['/me/events', '/me/calendars/*/events'],
      request: function (args) {
        return {
          path: calendarPath(args) + '/events',
          fields: EVENT_SUMMARY_FIELDS,
          restFields: true,
          query: [
            ['$orderby', 'start/dateTime'],
            ['$top', args.limit || 10],
            ['$skip', args.skip],
            ['$filter', args.filter],
            ['$count', true]
          ]
        };
      },
      project: function (data) { return listOf(data, 'events', mapEventSummary); }
    }),
    'outlook.get_event': mailboxRead('get_event', CALENDAR_ITEM_PARAMS, {
      scopes: CALENDAR_SCOPES,
      paths: ['/me/events/*'],
      request: function (args) { return { path: '/me/events/' + encodeURIComponent(args.event_id), fields: EVENT_DETAIL_FIELDS }; },
      project: function (data, args) {
        return itemOf(data, args.event_id, function (event) { return { event: mapEventDetail(event) }; });
      }
    }),
    'outlook.get_calendar_view': mailboxRead('get_calendar_view', CALENDAR_VIEW_PARAMS, {
      scopes: CALENDAR_SCOPES,
      paths: ['/me/calendarView', '/me/calendars/*/calendarView'],
      request: function (args) {
        return {
          path: calendarPath(args) + '/calendarView',
          fields: EVENT_SUMMARY_FIELDS,
          restFields: true,
          query: [
            ['startDateTime', args.start],
            ['endDateTime', args.end],
            ['$orderby', 'start/dateTime'],
            ['$top', args.limit || 50]
          ]
        };
      },
      project: function (data) { return listOf(data, 'events', mapEventSummary); }
    }),

    'outlook.create_draft': guarded('outlook.create_draft', 'write', MAIL_COMPOSE_PARAMS, 'unverified-outlook-create-draft-mutation'),
    'outlook.create_event': guarded('outlook.create_event', 'write', EVENT_WRITE_PARAMS, 'unverified-outlook-create-event-mutation'),
    'outlook.delete_event': guarded('outlook.delete_event', 'destructive', DELETE_EVENT_PARAMS, 'unverified-outlook-delete-event-mutation'),
    'outlook.delete_message': guarded('outlook.delete_message', 'destructive', MESSAGE_ID_PARAMS, 'unverified-outlook-delete-message-mutation'),
    'outlook.forward_message': guarded('outlook.forward_message', 'write', FORWARD_PARAMS, 'unverified-outlook-forward-message-mutation'),
    'outlook.get_schedule': guarded('outlook.get_schedule', 'write', GET_SCHEDULE_PARAMS, 'unverified-outlook-calendar-post-read'),
    'outlook.move_message': guarded('outlook.move_message', 'write', MOVE_MESSAGE_PARAMS, 'unverified-outlook-move-message-mutation'),
    'outlook.reply_to_message': guarded('outlook.reply_to_message', 'write', REPLY_PARAMS, 'unverified-outlook-reply-message-mutation'),
    'outlook.respond_to_event': guarded('outlook.respond_to_event', 'write', RESPOND_EVENT_PARAMS, 'unverified-outlook-respond-event-mutation'),
    'outlook.send_message': guarded('outlook.send_message', 'write', MAIL_COMPOSE_PARAMS, 'unverified-outlook-send-message-mutation'),
    'outlook.update_event': guarded('outlook.update_event', 'write', EVENT_WRITE_PARAMS, 'unverified-outlook-update-event-mutation'),
    'outlook.update_message': guarded('outlook.update_message', 'write', UPDATE_MESSAGE_PARAMS, 'unverified-outlook-update-message-mutation')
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
            service: OUTLOOK_SERVICE,
            sideEffectClass: handlers[slug].sideEffectClass,
            params: handlers[slug].params
          }
        });
      }
    }
  }

  global.FsbHandlerOutlook = handlers;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
