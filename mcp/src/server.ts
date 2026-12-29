import { readFileSync } from 'node:fs';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { FSB_MCP_VERSION, FSB_SERVER_NAME } from './version.js';
import type { ToolMode } from './compact/register.js';

const serverIcon = {
  src: `data:image/png;base64,${readFileSync(new URL('../assets/fsb-mcp-icon.png', import.meta.url)).toString('base64')}`,
  mimeType: 'image/png',
};

/**
 * The rules that hold for many tools at once, said once. The tools repeat only
 * a few words of them (extension/ai/tool-definitions.js), because every client
 * is sent the whole tool list. Not every client shows this text to its model,
 * so each tool's own description still has to be enough to call it. Keep it
 * under 2,000 characters: Claude Code cuts longer instructions off.
 */
export const SERVER_INSTRUCTIONS = `FSB drives the user's own browser, with the logins the user has there.

Tabs: you can act only on tabs you own, the ones you opened with open_tab or took over with switch_tab. list_tabs shows them. With one tab, leave tab_id out; with several, pass it. TAB_NOT_OWNED means the tab belongs to the user or to another agent: use one of yours, or open one. Several agents can share the browser, 8 at a time unless the user changed it.

Focus: tabs open and work in the background. Pass active: true to open_tab or switch_tab only when the user needs to see the tab.

visual_reason, client, is_final: tools that act on a page need the first two, and the page shows them to the user while you work. visual_reason is a few words on what you are doing; client is your app's name, and a name FSB does not know comes back with the list it accepts. is_final: true on your last action clears the display at once; otherwise it fades after a minute.

change_report: most actions return one, so you often need no read after them. It lists url, dialogs_opened, nodes_added, nodes_removed, attrs_changed, inputs_changed and focus_shift for the area around the target. If it has truncated: true, or is empty where you expected a change, call read_page.`;

/**
 * The instructions of the compact tool list (mcp/src/compact/), under the same
 * 2,000-character budget. The first 512 characters stand alone: a client that
 * shows only the start of them still learns the four tools and the call shape.
 * The rule for compact results is stated here and nowhere else.
 */
export const COMPACT_SERVER_INSTRUCTIONS = `FSB drives the user's own browser, with the logins the user has there. Four tools reach every FSB operation by name: fsb_read (reads), fsb_nav (tabs, navigation, scrolling), fsb_act (clicks, typing, forms) and fsb_sensitive (scripts, saved logins and cards, files, autopilot, settings). Call {"op": name, "args": {...}}, or {"steps": [...]} to run up to 12 in order. A tool also runs the operations of the tools before it. fsb_read {"op":"help"} lists them all.

Tabs: you act only on tabs you own: those you opened with open_tab or took with switch_tab. With one tab leave tab_id out; with several pass it, once beside steps for a whole batch. TAB_NOT_OWNED: use one of yours, or open one. Tabs work in the background; pass active: true only when the user needs to see one.

reason: a few words the page shows the user while you act. Left out, FSB writes one from the operation. client is filled in from your app's name. is_final: true on your last action clears the display.

Batches: steps that do not need each other's results go in one call. A batch stops at the first failure or uncertain outcome and says what ran, what failed and what did not run.

Results are JSON without indentation, tool and ownershipToken. change_report lists only what changed: url as {before, after} when the page moved; the other fields (nodes_added, inputs_changed, focus_shift, title_changed, truncated and the rest) only when not empty, zero, null or false. {} means nothing changed. If it has truncated, or is empty where you expected a change, call read_page.`;

/**
 * Create and return the FSB MCP server instance.
 * Tool, resource, and prompt registration is handled separately
 * by the modules imported in index.ts.
 */
export function createServer(tools: ToolMode = 'full'): McpServer {
  return new McpServer(
    { name: FSB_SERVER_NAME, version: FSB_MCP_VERSION, icons: [serverIcon] },
    {
      capabilities: {
        tools: {},
        resources: {},
        prompts: {},
        logging: {},
      },
      instructions: tools === 'compact' ? COMPACT_SERVER_INSTRUCTIONS : SERVER_INSTRUCTIONS,
    },
  );
}
