# 0026. Give the plugin directory a square, version-free icon

- Status: Superseded by 0033
- Date: 2026-12-03

Superseded by [0033](0033-plugin-directory-icon-is-the-rounded-app-icon.md): the listing icon is now the rounded app icon without its version tag, a copy of the MCP icon.

## Context and problem statement

The Full Self Browsing plugin for Claude names an icon in its `plugin.json`. Only Anthropic's plugin directory reads it, for the listing people browse on claude.ai and in Cowork; Claude Code ignores it. Claude Code's validator says the directory takes that file as the listing icon once, the first time the plugin is saved or submitted in the developer portal, and never again. The directory asks for a square PNG or JPEG of 512 to 2048 px a side, under 2 MB. Its documentation does not say whether it rounds or crops the image.

## Considered options

The shipped app icon cuts its corners at a radius of 30/128 with transparent pixels and carries the version tag under the mark. On a listing that is set once, the tag would keep showing the version of the day it was submitted, and pre-cut corners could be rounded a second time or show the page colour if the directory applies its own shape. The README wordmark has no tag but sets its letters closer together than the app icon, so the listing would not match the toolbar.

## Decision outcome

Use the app icon's artwork, `extension/assets/fsb_logo_dark.png`, with the version tag removed and the mark centred, as a full-bleed black square with no alpha channel: `plugins/claude/assets/logo.png`, 1000 px. The F, S and B are the toolbar icon's own pixels. The same rule applies to any other catalog that keeps the first icon it is given.

The MCP server and MCP registry use this version-free artwork with the app icon's rounded corners. [MCP icon](../../mcp/assets/fsb-mcp-icon.png)

## Consequences

The listing matches the toolbar icon at any size and does not date. `scripts/claude-plugin-checks.mjs` refuses a plugin icon that is not square, not 512 to 2048 px, or has an alpha channel or palette, and `tests/claude-plugin-spec.test.js` proves it. Before the first save in the portal, check this file: a later change does not reach the listing.

## Evidence

[Brand rules](../foundations/brand.md) · [Plugin icon, now at its 0033 path](../../plugins/claude/.claude-plugin/icon.png) · [Plugin checks](../../scripts/claude-plugin-checks.mjs) · [Claude Code plugin manifest reference](https://code.claude.com/docs/en/plugins-reference)
