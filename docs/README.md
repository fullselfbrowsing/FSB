# FSB guides

FSB connects an AI agent to the browser profile you use. Start with the [agent setup guide](../README.md#connect-your-agent), then follow the guide for your task.

| I want to… | Guide |
| --- | --- |
| Connect my agent and make the first call | [MCP quick start](../mcp/README.md#quick-start) |
| Configure a particular client or install the agent skill | [Client configurations](../mcp/docs/clients.md) · [Agent Skill](../skills/fsb/USAGE.md) · [Grok Bot plugin](../plugins/grok-bot/README.md) |
| Choose a profile, read a page, or work across tabs | [Browser tools and tab ownership](../mcp/docs/browser-tools.md) |
| Watch a page, run an app operation, or review a session | [Watchers, capabilities, and replay](../mcp/docs/browser-tools.md#tools) · [Google Sheets operations](google-sheets-api.md) |
| Understand how a login or card reaches the page | [Vault tools](../mcp/docs/browser-tools.md#the-fsb-vault-for-logins-and-cards) · [Site permissions and audit records](LEGAL.md) |
| See which sign-ins the vault fills, worldwide (PINs, customer numbers, security questions, two-step sign-ins) | [Sign-in types around the world](vault-login-types.md) |
| Give a task directly to the extension | [Side panel, providers, memory, and local data](../extension/README.md) |
| Diagnose a connection or configure the local helper | [Runtime and diagnostics](../mcp/docs/runtime.md) · [Package compatibility](../mcp/docs/releases.md) |
| Build or change FSB | [Contributing](../CONTRIBUTING.md) · [Design system](../DESIGN.md) · [Showcase and Express server](../showcase/README.md) |
| Understand the projects behind FSB | [Research and runtime components](../Research/README.md) · [Mind2Web results](../mind2web/README.md#benchmark-results) |
| Identify FSB in an MCP host | [Server and plugin icons](mcp-custom-icons.md) |

The [extension changelog](../CHANGELOG.md) and [MCP changelog](../mcp/CHANGELOG.md) track their respective releases.

## Acknowledgements

OpenTabs inspired FSB’s catalog of first-party browser operations. The vault reads and writes KeePass files with kdbxweb, hash-wasm, @xmldom/xmldom, and fflate. KeePassXC provides the reference for vault interoperability and site matching. [Bundled licenses](../extension/lib/licenses/)

**Graphify Labs / Graphify** informed the local graph design through a conceptual-only review of [Graphify](https://github.com/Graphify-Labs/graphify) at commit `abff1b1ca4052fcf9d955c5f6a034088723f4536`. The reviewed project is MIT licensed, with upstream copyright `Copyright 2026 Safi Shamsi`. Reviewed files: `LICENSE`, `docs/how-it-works.md`, `ARCHITECTURE.md`, `graphify/ids.py`, `graphify/validate.py`, and `graphify/cache.py`. Conceptual influences: bounded extraction, validate-before-build, evidence-bearing records/relations, fingerprints, and traversal. Integration status: no copied code; no runtime dependency. Copied-code inventory: empty (`[]`).
