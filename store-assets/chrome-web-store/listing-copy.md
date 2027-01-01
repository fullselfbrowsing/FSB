# Chrome Web Store Listing Copy

## Title

FSB v1.2.0

## Summary

FSB gives your AI agent tools to work in the browser you’re already signed into.

## Description

Connect Claude Code, Codex, Cursor, or another MCP client to the browser profile you use. Your agent can open a task tab, find a heading or link, fill a form, and bring results back to your conversation. Direct MCP calls use your client’s model.

Install FSB in your profile, run the local MCP installer for your client, and reload the client. See supported agents at https://full-selfbrowsing.com/#works-with. Try asking your agent to find the demo trailer on FSB’s About page and return its title and watch link.

FSB can also watch a page element for a change, look up app-specific capabilities, and show the steps in a recorded session. Page actions show a short description in the task tab.

Give your task to your connected AI agent. It uses FSB’s browser tools for each step. Open the Control Panel from the toolbar to manage settings, recordings, and your vault.

FSB’s vault stores logins, one-time codes, and cards in an encrypted KeePass database on your device. The extension fills logins in the matching site and asks before filling a card. You can import or export a .kdbx file on the Vault page.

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
- Choose up to five 1280 × 800 screenshots per listing from the [light set](screenshots/light/) or [dark set](screenshots/dark/).
- Small promo tile: `small-promo-tile-440x280.png`
- Marquee promo tile: `marquee-promo-tile-1400x560.png`

## Data Collection

FSB collects opt-out anonymous usage telemetry so the project can publish aggregate adoption metrics (total installs, active sessions, token throughput) at https://full-selfbrowsing.com/stats. Telemetry never touches the pages you browse and can be disabled in one click from the Control Panel.

What FSB collects:

- A random per-install UUID stored locally as `fsbInstallUuid` in `chrome.storage.local` (generated client-side, never tied to user identity).
- The name of the MCP client used (Claude Code, Cursor, Codex, …) — drawn from a fixed allowlist.
- The name of the model used (grok-4-fast, claude-opus-4, …) — drawn from a fixed allowlist.
- Browser-call token estimates and separate whole-task token reports. Each task report includes a random receipt ID, completion minute, client, tool-use category, and measured or estimated tokens. Estimates include a model version and range. Measured reports include cache hits when available.
- A count of active FSB agents on the install (an integer).

Share failure diagnostics is on by default in Advanced Settings. It sends counts of failures by extension version, kind of browser, install source (a store or a development copy), operation, whether Autopilot or a connected agent ran it, cause and recovery status, sometimes including how a target was selected. Reports exclude identifiers, browsing history, transcripts, selectors, tool inputs and raw errors. Turning off usage reporting also stops diagnostics. FSB keeps only daily diagnostic counts for 90 days. The hosting provider, Fly.io, may retain client IPs in sampled troubleshooting traces for up to 60 days.

Complimentary Credits:

A new install can run tasks and voice input without an API key, on FSB's account at OpenRouter, for a limited amount of use. With Complimentary Credits, your instructions, the page content a task needs, the model's answers and what you say to the mic pass through FSB's server to OpenRouter, which runs the models. FSB's server stores and logs none of it. It keeps a hash of a random credits ID (`fsbTrialId`, made in your browser and separate from the telemetry ID), when the credits started, how much is used and how many requests were made, for 400 days. To limit new credits per network it keeps a count next to a hash of the request IP with a daily-rotating salt, for two days, never next to a credits ID. OpenRouter receives the content without your credits ID or IP address. With an API key of your own, none of this reaches FSB's servers: your browser talks to your provider directly.

<!-- For the publisher: leave this section, and the line "Your voice, if you save it for Only me" under "What FSB does NOT collect", out until the package carries the voice lock's model. No released version has the setting yet (CHANGELOG.md, #250). -->

Listening to one voice:

A version of FSB with the "Listen to" setting can listen to one voice and ignore others where it can tell them apart. It hears everyone until you choose. It compares voices on your computer. If you choose "Only me", you first read a few sentences aloud, and FSB keeps 192 numbers that tell your voice from others, encrypted in your browser, and neither the sound nor the words. Those numbers are never sent anywhere, no agent can read them, and you delete them in the Control Panel. This is a filter, not proof of who speaks: somebody else can get through, and so can a recording of your voice.

What FSB does NOT collect:

- Page URLs, hostnames, or browsing history.
- Prompts, instructions, task descriptions, or any natural-language text sent to the model provider. With Complimentary Credits they pass through FSB's server and are not kept.
- Page DOM, screenshots, page content, or AI responses. With Complimentary Credits the page content a task needs and the answers pass through FSB's server and are not kept.
- Audio from the mic or its transcript. With Complimentary Credits they pass through FSB's server and are not kept.
- Your voice, if you save it for "Only me". What FSB keeps of it stays encrypted on your device.
- Plaintext IP addresses (the server hashes the request IP with a daily-rotating salt for rate limiting and discards it).
- Names, usernames, account handles, or any free-form identity fields.
- Email addresses, phone numbers, or contact information.
- Anything in your FSB vault: logins, one-time codes, and cards stay encrypted on your device.

Retention:

- Raw events and completion minutes expire after seven days. Day-level task receipts are retained for corrections and erased with the installation ID.
- We keep daily totals for each installation, including its approximate region, indefinitely unless you request erasure for that installation.
- Global aggregates (one row per day, no per-install dimension): indefinite, so historical charts on `/stats` remain stable.

Opt-out path:

- Open the FSB Control Panel, scroll to Advanced Settings, and toggle off "Send anonymous usage data". The change takes effect immediately.

Limited Use affirmation:

FSB's anonymous usage telemetry is used only to compute aggregate usage statistics displayed publicly at full-selfbrowsing.com/stats. The data is never sold, never shared with third parties, never used for advertising, and never used to train any machine-learning models. This commitment satisfies the Chrome Web Store's Limited Use requirement.

Full privacy policy:

- https://full-selfbrowsing.com/privacy#telemetry-disclosure
