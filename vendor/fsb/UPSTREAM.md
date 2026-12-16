# Upstream

Pinned commit: 83b9b3bae898441ee134af7b9fc4cafd6fc0e512

Version: fsb-mcp-server 1.0.0

Source:
- This pin is the head of upstream pull request 212, "fix(extension): keep agent tabs working in the background", on branch `LakshmanTurlapati/lakshmanturlapati/investigate-background-tab-issue`.
- It was taken on 2026-12-15 at the owner's request. The pull request was open and not yet merged into `main`, and npm `latest` was still 0.95.0.
- The pull request's base is the previous pin, so this tree is that pin plus the pull request's changes.
- When the pull request merges, vendor again from `main`.

Previous pins:
- 1a9abc52db57d1365b9d6318aa908f20d24afc82: fsb-mcp-server 0.95.0, `main` on 2026-12-10.
- Before that, 39dc1941b3bfc28ce796c2fc23470765ae4c55e8: fsb-mcp-server 0.11.5.

`mcp/` (except `mcp/build/`, which is built here), `scripts/`, and `extension/ai/tool-definitions.js` are copies of the pinned commit. `mcp/src/phone/`, `mcp/src/lan-listener.ts`, and `mcp/test/` are ours. The relay that `mcp/src/relay/` held was removed on 2026-12-15, with the `remotes[]` entry it had added to `mcp/server.json`.

The files under `skills/fsb/` (`SKILL.md`, `USAGE.md`, `.mcp.json`, `.claude-plugin/plugin.json`, and `references/*.md`) were fetched read-only at the pinned commit. The build's last step, `scripts/stage-claude-skill.mjs`, reads them. No other path of that directory is vendored.

Do not push this tree to fullselfbrowsing/FSB.
