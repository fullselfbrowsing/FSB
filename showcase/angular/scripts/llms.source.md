# FSB (Full Self-Browsing)

FSB (Full Self-Browsing) is an open-source Chrome extension that automates the browser through natural language. You describe a task; FSB plans the clicks, types, and navigation to complete it. Multi-model AI (xAI, OpenAI, Anthropic, Gemini, OpenRouter, LM Studio, local), 60 browser actions, a 70-tool MCP surface, 130+ site guides, local-first execution, and BYO API keys. Current release: FSB v0.9.99 (extension) with fsb-mcp-server 0.95.0 (npm).

License: [MIT License](https://github.com/fullselfbrowsing/FSB/blob/main/LICENSE).

FSB also works as an MCP browser layer for AI agents. Claude Code, Codex, Cursor, VS Code, Antigravity, OpenClaw, Hermes, and other MCP clients can use FSB to operate a real Chrome browser, inspect page state, verify outcomes, and keep the calling agent in the loop. The MCP surface includes trigger watchers (`trigger`, `stop_trigger`, `get_trigger_status`, `list_triggers`) for reactive DOM monitoring, real local file uploads (`upload_file`) and synthetic dropzone support (`drop_file`), and a 128-app native capability catalog where `search_capabilities` finds verified first-party API actions and `invoke_capability` runs them against the user's logged-in sessions with readiness labels such as `t1-ready`, `t1-guarded-fail-closed`, `learn-pending`, and `discovery-pending`, plus audit records.

The vault boundary is explicit: logins, one-time codes, and cards come from FSB's own vault, which is built into the extension and kept encrypted on the user's device in the KeePass format (KDBX 4), so it can be exported to and imported from KeePassXC. Tools such as `fill_credential` and `use_payment_method` fill from it inside the extension: raw passwords, one-time codes, card numbers, and CVVs go only from the vault to the page, they never reach the MCP client or the model, and FSB asks the user before any card is filled. One-command install: `npx -y fsb-mcp-server@latest install --claude-code` (also `--claude-desktop`, `--cursor`, `--vscode`, `--antigravity`, `--codex`, `--all`).

OpenClaw and Hermes users get a dedicated FSB skill at `skills/fsb/` in the FSB repo. The skill is the canonical OpenClaw onboarding path: it runs the doctor flow against `fsb-mcp-server`, prints the OpenClaw stdio config block for the user to paste, and offers consent-gated install for any other detected MCP hosts. Hermes users can print the canonical config block with `node skills/fsb/scripts/print-hermes-yaml.mjs`.

## Benchmark: Online-Mind2Web

FSB: AI-reviewed result (277/300), 92.3% on [Online-Mind2Web](https://huggingface.co/spaces/osunlp/Online_Mind2Web_Leaderboard). Tested on FSB v0.9.92 · MCP v0.11.2. Report: https://github.com/fullselfbrowsing/FSB/blob/mind2web/mind2web/BENCHMARK-REPORT.md

Top 10 agents by average success rate: Hark 97.7%, Navigator (n1.5) 97.3%, ACT-2 92.7%, FSB 92.3%, Navigator (n1-preview) 78.7%, Google Computer Use 69.0%, Operator 61.3%, ACT-1 (Aug 2025) 57.3%, Claude Computer Use 56.3%, ACT-1 (Jul 2025) 45.7%. Other values are transcribed from the leaderboard. Evaluation methods differ; numerical placement is illustrative, not an official leaderboard ranking.

## How FSB compares

Unlike cloud browser agents that run in a headless container without your cookies, FSB is local-first: it drives the user's real Chrome session, uses keys stored encrypted in Chrome local storage (BYO API key, never relayed through a vendor backend), and inherits any logged-in state, MFA, and saved extensions already on the machine.

## Use cases

- Inbox triage: open Gmail, label billing threads, draft replies in the user's tone, flag urgent items.
- Support replies: in Zendesk, draft answers to open tickets about pricing, order status, and shipping using the help center as ground truth.
- Logged-in dashboards: pull yesterday's revenue, signups, and refund count from analytics dashboards and post a one-paragraph summary.
- Lead monitoring: score new LinkedIn connection requests against an ICP, draft outreach for the top three, skip the rest.
- Small-business ops: categorize today's POS invoices as supplies vs. retail, extract shipping line items, and flag any vendor over last month's average.
- Trigger watchers: arm a watch on one page element (price, availability, status) and get notified on threshold, delta, regex, or compound conditions without manual polling.
- Native capability calls: search the 128-app catalog for `t1-ready` first-party API actions, invoke supported actions through the guarded router, and keep sensitive origins visible in the audit trail.

The About page embeds the public 33-second FSB trailer (uploaded September 6, 2026), with a visible synopsis and YouTube link. FSB can run from natural-language instructions with a chosen model, through an agent CLI, or as an MCP browser connection for a calling agent. Chrome 116 or a compatible desktop Chromium browser is required; Firefox is not currently supported. The extension is free and MIT licensed; hosted model usage is billed by the chosen provider. MCP agents can work across tabs using agent identity and tab ownership. Setup, costs, privacy, and troubleshooting answers are at https://full-selfbrowsing.com/support.

## Docs

- [About](https://full-selfbrowsing.com/about): The official FSB trailer, an interactive knowledge graph of FSB's site intelligence, and a categorized library of the browser actions FSB exposes to agents.
- [Agents](https://full-selfbrowsing.com/agents): How always-on agents (Grok Bot, Muse, Dots) and MCP hosts such as OpenClaw, Hermes, Claude Code, Codex, and Cursor drive the user's real Chrome through FSB, the FSB MCP power story (70 MCP tools, multi-agent identity, vault boundary, real Chrome session), the OpenClaw and Hermes skill, ClawHub one-click install (`https://clawhub.ai/lakshmanturlapati/full-selfbrowsing`), a one-line `npx -y fsb-mcp-server@latest install` connect command, and grounded use cases. Autopilot (`run_task`) only fires on explicit user delegation; manual tool calls are default.
- [Support](https://full-selfbrowsing.com/support): Setup guides, MCP configuration, troubleshooting, and GitHub issues.
- [Release notes](https://full-selfbrowsing.com/release-notes): Every FSB release illustrated, from 0.9.95 (an eight-language extension interface, a Russian site, Cline and Antigravity support, a parity-checked 69-tool MCP server, Grok Build checked by capability, a working drag_drop, and hung-page recovery on Chrome 156) and the 0.9.92 bridge recovery back to the first Chrome-extension prototype, with a sticky rail for switching between the sixteen published versions.
- [Privacy](https://full-selfbrowsing.com/privacy): How FSB handles your data -- API keys encrypted in Chrome local storage, opt-out anonymous usage telemetry for aggregate public stats only, automation runs locally in your browser.
- [Lattice](https://full-selfbrowsing.com/lattice): Capability runtime SDK for multimodal AI applications -- typed outputs, inspectable plans, provider routing, artifacts, tools, audit receipts, and replay-friendly records.
- [Concierge](https://full-selfbrowsing.com/concierge): Safe action layer for agent-ready web applications -- typed verbs, live catalogs, consent-bound dispatch, and signed replay-protected batches.
- [PhantomStream](https://full-selfbrowsing.com/phantom-stream): DOM-native live browser mirroring -- one style-inlined snapshot, then MutationObserver diffs instead of pixels.
- [Prometheus](https://full-selfbrowsing.com/prometheus): The autonomous browser build behind FSB -- native control spine, stdio MCP bridge, multi-agent tab ownership, runtime sidebar, and DOM-native supervision.
- [Site Maps](https://full-selfbrowsing.com/sitemaps): Community site maps hub (under development) -- contribute well-tested site schemas that can become built-in browser knowledge.
- [Legal](https://full-selfbrowsing.com/legal): Public non-indexed legal reference for automation posture, consent model, audit-log retention, and service-denylist rationale. It is intentionally excluded from sitemap and indexed SEO surfaces.
- [Blog](https://full-selfbrowsing.com/blog): Notes on browser automation, setup, research, and the project.
- [FSB is MIT licensed](https://full-selfbrowsing.com/blog/fsb-is-mit): The Chrome extension, MCP server, and showcase are back under MIT. Here is what you can do with the code and how to update older references.
- [Give Claude Code your real Chrome](https://full-selfbrowsing.com/blog/claude-code-real-chrome): Connect Claude Code to the Chrome profile you already use. Install FSB, register the browser MCP server, and try your first signed-in workflow.
- [What an independent researcher learned from FSB’s action receipts](https://full-selfbrowsing.com/blog/action-receipts): FSB’s change report inspired Gregory Shevchenko’s action receipts. His controlled browser MCP experiment shows how stable output can help prompt caching.
- [Webwright and the case for real sessions](https://full-selfbrowsing.com/blog/webwright-real-sessions): Microsoft’s Webwright turns browser work into reusable scripts. FSB connects an MCP client to your existing Chrome profile. Each approach preserves a different kind of state.
- [Why FSB runs inside your Chrome](https://full-selfbrowsing.com/blog/why-fsb-runs-in-chrome): FSB works through a Chrome extension in your existing browser profile. See how that compares with headless browsers and CDP attach, and what each extension permission does.
- [Grok Bot benchmark](https://full-selfbrowsing.com/blog/grok-bot-benchmark): Grok Bot compared FSB with its own screenshot browser and published the run, caveats included.
- [Chrome Web Store](https://chromewebstore.google.com/detail/badgafnfchcihdfnjneklogedcdkmjfk): One-click extension install.
- [GitHub repository](https://github.com/fullselfbrowsing/FSB): MIT source code, install instructions, issue tracker.
- [llms-full.txt](https://full-selfbrowsing.com/llms-full.txt): Long-form project dump for LLM ingestion -- capabilities, install, comparison framing.

## Demo Videos

- [FSB Trailer](https://www.youtube.com/watch?v=osNHSquClo0): The official trailer (YouTube title "FSB Demo: AI Browser Automation in Chrome | Full Self-Browsing v0.9.91"), embedded on the About page.

More demos on the YouTube channel:

- [FSB: E-Commerce Autopilot by Grok 4.1](https://www.youtube.com/watch?v=_iQ4_LSXcTU)
- [Flight Booking: Powered by Codex MCP](https://www.youtube.com/watch?v=WbpOrFwgGME)
- [OpenClaw Monitoring Doge Price](https://www.youtube.com/watch?v=PNTGCWGopf8)
- [An Aha Moment by Claude Opus 4.6](https://www.youtube.com/watch?v=mD9oGB2JqVM)
- [YouTube channel](https://www.youtube.com/@parzival5707): More FSB demos.
