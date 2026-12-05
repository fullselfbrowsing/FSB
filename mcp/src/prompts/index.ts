import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

/**
 * Register MCP prompt templates for common FSB workflows.
 * Prompts provide pre-built instruction patterns that agents
 * can use to accomplish common browser automation tasks.
 */
export function registerPrompts(server: McpServer): void {
  // Browser Automation Guide -- teaches the read-then-act workflow
  server.registerPrompt(
    'browser-automation-guide',
    {
      title: 'Browser Automation Guide',
      description: 'Learn the recommended workflow for browser automation with FSB tools. Covers the read-then-act pattern, tool selection, and common patterns.',
    },
    () => ({
      messages: [
        {
          role: 'user' as const,
          content: {
            type: 'text' as const,
            text: `# Work in the browser with FSB

Chrome runs MCP-only. Carry out the user's whole task from this client with the direct browser tools below. On builds with built-in Autopilot, use run_task only when the user specifically asks the extension to run the task.

1. Open a task tab with open_tab. Supply the URL, a short visual_reason, and your client's supported label. Use the tab ID returned by the tool in subsequent calls.
2. Read get_page_snapshot for an overview or get_dom_snapshot for elements and selectors. Use get_text for a heading and get_attribute for a link's href.
3. Choose an action from tools/list and follow its input schema. After a click or form edit, inspect its change report or read the affected element. For a changing page value, use trigger with a selector and a condition.
4. Return the observed value to the user, along with the source URL when relevant.

Try this task: Open FSB’s About page in a new tab. Find the demo trailer and give me its title and YouTube link.
The source is https://full-selfbrowsing.com/about. Read the trailer heading with get_text and its watch link with get_attribute.`,
          },
        },
      ],
    }),
  );

  // Tool Reference -- categorized tool list with usage examples
  server.registerPrompt(
    'tool-reference',
    {
      title: 'FSB Tool Reference',
      description: 'Find the tool for a browser task and inspect the schemas exposed by this server.',
    },
    () => ({
      messages: [
        {
          role: 'user' as const,
          content: {
            type: 'text' as const,
            text: `# FSB Tool Reference

Use MCP tools/list for the names and input schemas available on this server. Copy the tab ID returned by open_tab into each page read.

| Task | Tools |
| --- | --- |
| Open a page and read its contents | open_tab, get_page_snapshot, get_text, get_attribute |
| Locate and use a control | get_dom_snapshot, click, type_text, select_option |
| Find a site-specific operation | search_capabilities, invoke_capability |
| Watch a value in a task tab | trigger, get_trigger_status, stop_trigger |
| Fill a saved login | list_credentials, fill_credential |
| Capture the result | capture_screenshot |
| Inspect or replay a session | list_sessions, get_session_detail, get_session_replay, replay_session |
| Complete a delegated task step by step in MCP-only Chrome | open_tab, get_dom_snapshot, click, get_text |
| Use built-in Autopilot on a build that supports it, at the user's request | run_task, get_task_status, stop_task |

For example, to return a link, use get_dom_snapshot to find its selector. Call get_attribute with that selector, the owned tab_id, and attribute set to href. Return the value to the user.`,
          },
        },
      ],
    }),
  );

  // 1. Search and Extract Data
  server.registerPrompt(
    'search-and-extract',
    {
      title: 'Search and Extract Data',
      description:
        'Navigate to a site, search for information, and extract structured data. Provide the site URL, search query, and fields to extract.',
      argsSchema: {
        site: z.string().describe('Website URL or name to search on'),
        query: z.string().describe('What to search for'),
        fields: z.string().describe('Comma-separated list of data fields to extract'),
      },
    },
    ({ site, query, fields }) => ({
      messages: [
        {
          role: 'user' as const,
          content: {
            type: 'text' as const,
            text: `Open ${site} in a task tab with open_tab and keep its tab ID. Find the search control with get_dom_snapshot and search for “${query}”. Read the results in that tab and return the fields ${fields} as structured JSON. Include the source URL.`,
          },
        },
      ],
    }),
  );

  // 2. Fill Out a Form
  server.registerPrompt(
    'fill-form',
    {
      title: 'Fill Out a Form',
      description:
        'Navigate to a page and fill out a form with provided data. Provide the page URL and field-value pairs.',
      argsSchema: {
        url: z.string().describe('URL of the page with the form'),
        formData: z.string().describe("Field-value pairs in 'field: value' format, one per line"),
      },
    },
    ({ url, formData }) => ({
      messages: [
        {
          role: 'user' as const,
          content: {
            type: 'text' as const,
            text: `Open ${url} in a task tab and use get_dom_snapshot to identify its fields. Fill them with the appropriate browser tools using these values:

${formData}

Check the visible field values. If the user requested submission, submit the form and read the resulting confirmation.`,
          },
        },
      ],
    }),
  );

  // 3. Monitor Page for Changes
  server.registerPrompt(
    'monitor-page',
    {
      title: 'Monitor Page for Changes',
      description:
        'Watch a page for specific content changes and report when they occur. Provide the URL and what to watch for.',
      argsSchema: {
        url: z.string().describe('URL of the page to monitor'),
        watchFor: z.string().describe('Description of the change to watch for'),
        interval: z.string().optional().describe("Check interval like '30s', '1m', '5m' (default: '30s')"),
      },
    },
    ({ url, watchFor, interval }) => ({
      messages: [
        {
          role: 'user' as const,
          content: {
            type: 'text' as const,
            text: `Open ${url} in a task tab. Find the element that shows “${watchFor}” and read its current value. Use trigger with that tab ID, the selector, and a matching condition. Use live-observe for a value that updates in place. For a value that updates on reload, use refresh-poll with a polling interval of ${interval || '30s'} expressed in milliseconds. Report the observed change and its source URL.`,
          },
        },
      ],
    }),
  );

  // 4. Navigate and Read
  server.registerPrompt(
    'navigate-and-read',
    {
      title: 'Navigate and Read',
      description:
        'Go to a URL and read its content, returning structured information. Provide the URL and what information to extract.',
      argsSchema: {
        url: z.string().describe('URL to navigate to'),
        extract: z.string().describe('What information to extract from the page'),
      },
    },
    ({ url, extract }) => ({
      messages: [
        {
          role: 'user' as const,
          content: {
            type: 'text' as const,
            text: `Open ${url} in a task tab with open_tab. Use the returned tab ID to inspect the page with get_page_snapshot. Find ${extract} and read it with get_text or get_attribute. Return the information with its source link.`,
          },
        },
      ],
    }),
  );
}
