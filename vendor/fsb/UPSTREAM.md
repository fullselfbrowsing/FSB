# Upstream

Pinned commit: 1a9abc52db57d1365b9d6318aa908f20d24afc82

Version: fsb-mcp-server 0.95.0

Previous pin: 39dc1941b3bfc28ce796c2fc23470765ae4c55e8 (fsb-mcp-server 0.11.5)

`mcp/`, `scripts/`, and `extension/ai/tool-definitions.js` are copies of the pinned commit. `mcp/src/phone/`, `mcp/src/relay/`, `mcp/src/lan-listener.ts`, and `mcp/test/` are ours.

The files under `skills/fsb/` (`SKILL.md`, `USAGE.md`, `.mcp.json`, `.claude-plugin/plugin.json`, and `references/*.md`) were fetched read-only at the pinned commit. The build's last step, `scripts/stage-claude-skill.mjs`, reads them. No other path of that directory is vendored.

Do not push this tree to fullselfbrowsing/FSB.
