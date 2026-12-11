# 0033. The plugin directory icon is the rounded app icon without its version tag

- Status: Accepted
- Date: 2026-12-09

Supersedes 0026. The version-free artwork and the 512 to 2048 px square from [0026](0026-plugin-directory-icon.md) stay; the full-bleed square without an alpha channel goes.

Note, 2026-12-09: the plugin directory's validator reads the listing icon only from `.claude-plugin/icon.png` (finding ICON_PLACED_ELSEWHERE), so the copy named below as `plugins/claude/assets/logo.png` moved to `plugins/claude/.claude-plugin/icon.png`, and `plugin.json` `icon` is `./.claude-plugin/icon.png`. The icon itself is unchanged. `scripts/claude-plugin-checks.mjs` now rejects any other icon path.

## Context and problem statement

[0026](0026-plugin-directory-icon.md) gave the Full Self Browsing plugin for Claude a full-bleed black square with no alpha channel, in case Anthropic's plugin directory rounds or crops listing icons itself. Before the first submission, the owner asked for the listing to show the same icon as the extension, without the version tag. Claude's published plugin documentation still says nothing about the icon's size, shape or corners, and `claude plugin validate --profile directory` accepts an icon with transparent corners. The directory is expected to keep the first icon it receives, so the choice has to be made before the first save in the portal.

## Considered options

1. Use the extension's rounded app icon without the version tag, the file the MCP server and registry already use, `mcp/assets/fsb-mcp-icon.png`.
2. Keep 0026's full-bleed square.
3. Keep the square but set the letters larger, so the mark reads better in small lists.

## Decision outcome

Chosen option 1: the listing matches the toolbar icon people already know, and the same file now serves the MCP server, the MCP registry and the plugin directory. `plugins/claude/assets/logo.png` is a byte copy of `mcp/assets/fsb-mcp-icon.png`, 1000 px with corners cut at the app icon's radius of 30/128 of its side. `scripts/build-icon-corners.mjs` cuts the MCP icon in place, like the toolbar icons, and keeps the plugin icon as one of its copies. Catalogs that keep the first icon they receive get this rounded, version-free icon.

## Consequences

If the directory applies its own rounded or circular mask, the corners may be rounded twice or show the page colour around the tile; check the preview in the portal before the first save. `scripts/claude-plugin-checks.mjs` no longer rejects an alpha channel; it still requires a square PNG of 512 to 2048 px. `tests/fsb-icon-corners.test.js` checks that the plugin icon is byte-identical to the MCP icon, and that the MCP icon carries the script's corners over black. There is no longer an opaque square master in the repository: a re-exported square, version-free icon is dropped at `mcp/assets/fsb-mcp-icon.png` and the corner script is run over it. The public plugin repository picks up the new icon at the next plugin version or the next manual export.

## Evidence

[Brand rules](../foundations/brand.md) · [Plugin icon](../../plugins/claude/.claude-plugin/icon.png) · [MCP icon](../../mcp/assets/fsb-mcp-icon.png) · [Icon corner script](../../scripts/build-icon-corners.mjs) `COPIES` · [Plugin checks](../../scripts/claude-plugin-checks.mjs) `checkListingIcon` · [Claude Code plugin manifest reference](https://code.claude.com/docs/en/plugins-reference)
