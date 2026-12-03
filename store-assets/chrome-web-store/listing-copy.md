# Chrome Web Store Listing Copy

## Title

FSB v0.9.99

## Summary

FSB gives your AI agent tools to work in the browser you’re already signed into.

## Description

Connect Claude Code, Codex, Cursor, or another MCP client to the browser profile you use. Your agent can open a task tab, find a heading or link, fill a form, and bring results back to your conversation. Direct MCP calls use your client’s model.

Install FSB in your profile, run the local MCP installer for your client, and reload the client. Follow the interactive guide at https://full-selfbrowsing.com/agents#walkthrough. Try asking your agent to find the demo trailer on FSB’s About page and return its title and watch link.

FSB can also watch a page element for a change, look up app-specific capabilities, and show the steps in a recorded session. Page actions show a short description in the task tab.

To give the extension a task directly, choose a model provider or local endpoint in the control panel and open the side panel. FSB’s vault stores logins, one-time codes, and cards in an encrypted KeePass database on your device. The extension fills logins in the matching site and asks before filling a card. You can import or export a .kdbx file on the Vault page.

## Category

Developer Tools

## Language

English

## Official URL

None, unless Google Search Console ownership is already registered for `full-selfbrowsing.com`.

## Homepage URL

https://full-selfbrowsing.com

## Support URL

https://full-selfbrowsing.com/support

## Global Promo Video

Leave blank unless you have a YouTube demo video ready.

## Asset Upload Map

- Store icon: `store-icon-128.png`
- Screenshots:
  - `screenshots/01-demo-task-input.png`
  - `screenshots/02-demo-task-result.png`
  - `screenshots/03-api-configuration.png`
  - `screenshots/04-dashboard-analytics.png`
  - `screenshots/05-intelligence-graph.png`
- Small promo tile: `small-promo-tile-440x280.png`
- Marquee promo tile: `marquee-promo-tile-1400x560.png`

## Data Collection

FSB v0.9.69 collects opt-out anonymous usage telemetry so the project can publish aggregate adoption metrics (total installs, active sessions, token throughput) at https://full-selfbrowsing.com/stats. Telemetry never touches the pages you browse and can be disabled in one click from the Control Panel.

What FSB collects:

- A random per-install UUID stored locally as `fsbInstallUuid` in `chrome.storage.local` (generated client-side, never tied to user identity).
- The name of the MCP client used (Claude Code, Cursor, Codex, …) — drawn from a fixed allowlist.
- The name of the model used (grok-4-fast, claude-opus-4, …) — drawn from a fixed allowlist.
- Aggregate input/output token counts per session.
- A count of active FSB agents on the install (an integer).

What FSB does NOT collect:

- Page URLs, hostnames, or browsing history.
- Prompts, instructions, task descriptions, or any natural-language text sent to the model provider.
- Page DOM, screenshots, page content, or AI responses.
- Plaintext IP addresses (the server hashes the request IP with a daily-rotating salt for rate limiting and discards it).
- Names, usernames, account handles, or any free-form identity fields.
- Email addresses, phone numbers, or contact information.
- Anything in your FSB vault: logins, one-time codes, and cards stay encrypted on your device.

Retention:

- Raw events: 7 days.
- Daily rollups (one row per install per day): 365 days.
- Global aggregates (one row per day, no per-install dimension): indefinite, so historical charts on `/stats` remain stable.

Opt-out path:

- Open the FSB Control Panel, scroll to Advanced Settings, and toggle off "Send anonymous usage data". The change takes effect immediately.

Limited Use affirmation:

FSB's anonymous usage telemetry is used only to compute aggregate usage statistics displayed publicly at full-selfbrowsing.com/stats. The data is never sold, never shared with third parties, never used for advertising, and never used to train any machine-learning models. This commitment satisfies the Chrome Web Store's Limited Use requirement.

Full privacy policy:

- https://full-selfbrowsing.com/privacy#telemetry-disclosure
