# FSB (Full Self-Browsing)

FSB gives your AI agent tools to work in the browser you’re already signed into. The client’s model chooses actions. A local MCP server passes calls to the extension, and the agent can read the results in the task tab.

FSB also has an agent of its own, Autopilot. Click FSB in the toolbar and Heads up, a bar on the page, takes the task: type it, or say it once voice input is on. A new install runs on Complimentary Credits, so it needs no API key. FSB for Android lets an agent work in the apps on your phone.

Source versions: FSB v1.1.0 (extension) with fsb-mcp-server 1.1.0. Check the [release guide](https://github.com/fullselfbrowsing/FSB/blob/main/mcp/docs/releases.md) for the feature set that belongs to each release.

License: [MIT License](https://github.com/fullselfbrowsing/FSB/blob/main/LICENSE).

## Connect and try a task

1. Install the [Chrome extension](https://chromewebstore.google.com/detail/badgafnfchcihdfnjneklogedcdkmjfk) in the chosen profile and keep a normal browser window open.
2. On that computer run `npx -y fsb-mcp-server@latest install --claude-code`, `npx -y fsb-mcp-server@latest install --codex`, or `npx -y fsb-mcp-server@latest install --cursor`. Use `install --list` to find other supported clients.
3. Reload the client and check its MCP tools for FSB. Direct tools use the client’s model.

> Open FSB’s About page in a new tab. Find the featured demo and give me its title and YouTube link.

On the [About page](https://full-selfbrowsing.com/about), the heading reads **Nine agents in nine tabs with FSB**. Its [watch link](https://www.youtube.com/watch?v=1rHZUAl3YYM) comes from the featured demo. [First-task walkthrough](https://github.com/fullselfbrowsing/FSB/blob/main/mcp/README.md#try-your-first-task)

## Benchmark: Online-Mind2Web

FSB: AI-reviewed result (277/300), 92.3% on [Online-Mind2Web](https://huggingface.co/spaces/osunlp/Online_Mind2Web_Leaderboard). Tested on FSB v0.9.92 · MCP v0.11.2. Report: https://github.com/fullselfbrowsing/FSB/blob/main/mind2web/BENCHMARK-REPORT.md

Top 10 agents by average success rate: Hark 97.7%, Navigator (n1.5) 97.3%, ACT-2 92.7%, FSB 92.3%, Navigator (n1-preview) 78.7%, Google Computer Use 69.0%, Operator 61.3%, ACT-1 (Aug 2025) 57.3%, Claude Computer Use 56.3%, ACT-1 (Jul 2025) 45.7%. Other values are transcribed from the leaderboard. Evaluation methods differ; numerical placement is illustrative, not an official leaderboard ranking.

## Common questions

### Is FSB free?

Yes, FSB is free and open source. New installs run Autopilot and its mic on Complimentary Credits, with limited usage and for up to 30 days. After that, add your own API key, whose provider sets and bills the usage, or run a local model in LM Studio. An agent connected over MCP uses its own model.

### What leaves my device?

Your vault, API keys, memories and session history stay on it. A task's instructions and the page or screen content it needs go to the AI provider or agent that runs it. With Complimentary Credits, that content and the mic's audio pass through FSB's server, which keeps none of it, only how much of the credits is used. Anonymous usage statistics are on by default and can be turned off. [Privacy policy](https://full-selfbrowsing.com/privacy)

### Which browsers and phones are supported?

Chrome 116 or later on a computer, and other Chromium browsers such as Edge, Brave, Opera and Vivaldi. FSB for Android needs Android 11 or later. Safari on the Mac is still being tested. Firefox is not supported, and there is no iPhone app.

## Docs

- [About](https://full-selfbrowsing.com/about): The nine-agent demo, the original trailer, an interactive knowledge graph of FSB's site intelligence, and a categorized library of the browser actions FSB exposes to agents.
- [FSB for Android](https://full-selfbrowsing.com/android): The Android app that lets the agent on your computer read the screen, tap, type and swipe in the apps on your phone. Setup, what the agent can and cannot do, and the download.
- [Connect an agent](https://full-selfbrowsing.com/#works-with): Find supported agents and install commands on Home.
- [Blog](https://full-selfbrowsing.com/blog): Research and field notes on browser automation.
- [Support](https://full-selfbrowsing.com/support): The questions people ask first, troubleshooting for the browser, the MCP server and the phone, and GitHub issues.
- [Release notes](https://full-selfbrowsing.com/release-notes): Versioned feature summaries.
- [Privacy](https://full-selfbrowsing.com/privacy): What stays on your device, what your agent or AI provider receives, how Complimentary Credits pass through FSB's server, and how to turn off anonymous usage statistics.
- [Lattice](https://full-selfbrowsing.com/lattice): Capability runtime SDK for multimodal AI applications -- typed outputs, inspectable plans, provider routing, artifacts, tools, audit receipts, and replay-friendly records.
- [Concierge](https://full-selfbrowsing.com/concierge): Safe action layer for agent-ready web applications -- typed verbs, live catalogs, consent-bound dispatch, and signed replay-protected batches.
- [PhantomStream](https://full-selfbrowsing.com/phantom-stream): DOM-native live browser mirroring -- one style-inlined snapshot, then MutationObserver diffs instead of pixels.
- [Prometheus](https://full-selfbrowsing.com/prometheus): The autonomous browser build behind FSB -- native control spine, stdio MCP bridge, multi-agent tab ownership, runtime sidebar, and DOM-based action tracing.
- [Site Maps](https://full-selfbrowsing.com/sitemaps): Community site maps hub (under development) -- contribute well-tested site schemas that can become built-in browser knowledge.
- [Legal](https://full-selfbrowsing.com/legal): Public non-indexed legal reference for automation posture, consent model, audit-log retention, and service-denylist rationale. It is intentionally excluded from sitemap and indexed SEO surfaces.
- [Chrome Web Store](https://chromewebstore.google.com/detail/badgafnfchcihdfnjneklogedcdkmjfk): One-click extension install.
- [GitHub repository](https://github.com/fullselfbrowsing/FSB): MIT source code, install instructions, issue tracker.
- [llms-full.txt](https://full-selfbrowsing.com/llms-full.txt): Detailed guide to installation, tools, and browser sessions.

## Demo Videos

### Can FSB run several agents in parallel across browser profiles?

Yes. [Nine agents in nine tabs with FSB](https://full-selfbrowsing.com/videos/nine-agents) ([YouTube, 1:30](https://www.youtube.com/watch?v=1rHZUAl3YYM)) shows nine agents using separate tabs across two Chrome profiles and one Brave window. They look for templates, icons and fonts for three projects. See the [agent assignments at 0:22](https://www.youtube.com/watch?v=1rHZUAl3YYM&t=22s) and the [tab map at 0:32](https://www.youtube.com/watch?v=1rHZUAl3YYM&t=32s).

### How do I connect Cursor to Chrome with FSB?

[Watch the setup walkthrough](https://full-selfbrowsing.com/videos/onboarding) ([YouTube, 0:36](https://www.youtube.com/watch?v=a39uVFqV0UI)). Install FSB in Chrome and choose Cursor on the [MCP setup screen at 0:18](https://www.youtube.com/watch?v=a39uVFqV0UI&t=18s). Run `npx -y fsb-mcp-server@latest install --cursor` in a terminal, then reload Cursor and check its MCP tools. For all supported clients, see the [`--all` example at 0:30](https://www.youtube.com/watch?v=a39uVFqV0UI&t=30s).

### More videos

- [Original FSB trailer](https://www.youtube.com/watch?v=osNHSquClo0) (0:33), linked from the [About page](https://full-selfbrowsing.com/about#demo-osNHSquClo0).
- [FSB: E-Commerce Autopilot by Grok 4.1](https://www.youtube.com/watch?v=_iQ4_LSXcTU)
- [Flight Booking: Powered by Codex MCP](https://www.youtube.com/watch?v=WbpOrFwgGME)
- [OpenClaw Monitoring Doge Price](https://www.youtube.com/watch?v=PNTGCWGopf8)
- [An Aha Moment by Claude Opus 4.6](https://www.youtube.com/watch?v=mD9oGB2JqVM)
- [YouTube channel](https://www.youtube.com/@parzival5707): More FSB demos.
