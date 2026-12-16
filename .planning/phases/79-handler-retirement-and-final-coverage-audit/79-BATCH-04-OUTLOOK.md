# Batch 04 Outlook review

Reviewed at FSB commit `dac6fe0b7ef484dbbae91d7a8f8db1ee6d203426`. The audit lists 11 baseline Outlook reads, all pending with compiler reason `unsupported-request`. The review matched each descriptor to its shipped handler and the corresponding OpenTabs source under `vendor/opentabs-snapshot/plugins/outlook/src/tools/`, pinned to `4b17021637d2cac12b8d84d21c40e765aa7b85e9`.

## Authorization hold

All 11 use the selected Outlook tab's origin check, then an authentication bridge that returns cached bearer credentials from the page into the extension. The legacy handler may retry with another cached credential after a 401 or 403. The bridge does not bind the grant to the selected mailbox, user, tenant, or operation's delegated permissions. Graph's `/me` is the grant's user and can differ from the account in the selected tab. The current extension has no supported delegated Graph grant bound to the selected tab. Microsoft documents an app-specific delegated consent flow and explicit account selection when more than one account is cached. The common Outlook, OneNote, and Teams Graph destination alone does not establish a shared authorized transport. See [shipped Outlook handler](../../../catalog/handlers/outlook.js), [browser transport](../../../extension/utils/capability-fetch.js), [Microsoft Graph delegated access](https://learn.microsoft.com/en-us/graph/auth-v2-user), and [MSAL account selection](https://learn.microsoft.com/en-us/entra/msal/javascript/browser/accounts).

## Held reads

Each row is held for the authorization gap above. Routes are GETs against Microsoft Graph v1.0. The last column records the reviewed shipped response and inputs.

| Slug | Graph route | Contract |
|---|---|---|
| `outlook.get_attachment_content` | `/me/messages/{message_id}/attachments/{attachment_id}` | File `contentBytes` yields decoded text or base64. Payload bounds and the handling of item and reference attachments need parity evidence. [Get attachment](https://learn.microsoft.com/en-us/graph/api/attachment-get?view=graph-rest-1.0) · [File attachment resource](https://learn.microsoft.com/en-us/graph/api/resources/fileattachment?view=graph-rest-1.0) |
| `outlook.get_calendar_view` | `/me/calendarView` or `/me/calendars/{calendar_id}/calendarView` | Returns expanded occurrences in the required date range. The default limit is 50. The timezone preference controls returned times. [List calendar view](https://learn.microsoft.com/en-us/graph/api/user-list-calendarview?view=graph-rest-1.0) |
| `outlook.get_current_user` | `/me` | Delegated `User.Read` covers the profile. The handler maps ID, display name, and email with a principal name fallback. [Get user](https://learn.microsoft.com/en-us/graph/api/user-get?view=graph-rest-1.0) |
| `outlook.get_event` | `/me/events/{event_id}` | Event detail includes body, attendees, and recurrence information, with an optional timezone preference. [Get event](https://learn.microsoft.com/en-us/graph/api/event-get?view=graph-rest-1.0) |
| `outlook.get_message` | `/me/messages/{message_id}` | Message detail includes body, recipients, and flags. The body requires `Mail.Read`. [Get message](https://learn.microsoft.com/en-us/graph/api/message-get?view=graph-rest-1.0) · [Mail permissions](https://learn.microsoft.com/en-us/graph/permissions-reference#mailreadbasic) |
| `outlook.list_attachments` | `/me/messages/{message_id}/attachments` | Projects metadata without attachment bytes. Graph documents delegated `Mail.Read`. [List attachments](https://learn.microsoft.com/en-us/graph/api/message-list-attachments?view=graph-rest-1.0) |
| `outlook.list_calendars` | `/me/calendars` | Returns calendar metadata and owner, with a limit of 50. The descriptor includes shared calendars, so grant and calendar ownership need verification. [List calendars](https://learn.microsoft.com/en-us/graph/api/user-list-calendars?view=graph-rest-1.0) |
| `outlook.list_events` | `/me/events` or `/me/calendars/{calendar_id}/events` | Returns event summaries and count. The default limit is 10. Caller-defined OData filters and offsets require a bounded contract, with page-two verification. [List events](https://learn.microsoft.com/en-us/graph/api/user-list-events?view=graph-rest-1.0) |
| `outlook.list_folders` | `/me/mailFolders` or `/me/mailFolders/{parent_folder_id}/childFolders` | Returns folder metadata and counts, with hidden folders excluded by default and a limit of 50. [List mail folders](https://learn.microsoft.com/en-us/graph/api/user-list-mailfolders?view=graph-rest-1.0) · [List child folders](https://learn.microsoft.com/en-us/graph/api/mailfolder-list-childfolders?view=graph-rest-1.0) |
| `outlook.list_messages` | `/me/mailFolders/{folder_id}/messages` | Defaults to Inbox and 10 summaries with previews and total count. Caller-defined OData filters must follow Graph's filter and sort constraints. Graph documents use of the complete continuation URL for server paging, while the descriptor exposes an explicit offset. [List messages](https://learn.microsoft.com/en-us/graph/api/user-list-messages?view=graph-rest-1.0) · [Graph pagination](https://learn.microsoft.com/en-us/graph/paging) |
| `outlook.search_messages` | `/me/messages` with `$search` | Defaults to 10 summaries. Graph documents message KQL search. The caller-defined expression still needs evidence for escaped syntax, bounded results, and mailbox scope. [Graph message search](https://learn.microsoft.com/en-us/graph/search-query-parameter#use-search-on-message-collections) |

## Verification

- Under Node 20.20.2, `tests/capability-head-handlers.test.js` passed 1,977 checks and `tests/capability-fetch.test.js` passed 92 checks using local fixtures.
- The audit retained all 1,166 baseline reads and 686 active recipes with fixture parity. All 11 Outlook operations remained pending with their shipped T1a handler routes. This review activated zero recipes. Signed-in checks and browser evidence remain deferred.
