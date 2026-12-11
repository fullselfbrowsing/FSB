# FSB icons in MCP clients

FSB advertises its identity when a client initializes the connection. The server embeds the version-free FSB mark on a rounded black tile as a PNG data URI in `serverInfo.icons`. This works over stdio without a network request for the icon. [Server identity](../mcp/src/server.ts) · [Packaged icon](../mcp/assets/fsb-mcp-icon.png)

The [registry manifest](../mcp/server.json) declares an HTTPS PNG for directory listings. The [Grok Bot plugin manifest](../plugins/grok-bot/.cursor-plugin/plugin.json) specifies its own bundled listing icon. A host chooses where to display each type of icon.

| Surface | Where the image comes from | How to check |
| --- | --- | --- |
| Running MCP server | `serverInfo.icons` in the initialization response | Reload the host and inspect FSB’s server entry or the MCP initialization response. |
| MCP directory | The `icons` array in `server.json` | Open the manifest URL and verify that it responds with the PNG. |
| Plugin marketplace | The plugin manifest and its assets | Open the plugin’s listing in the host. |
| Browser tab | The extension’s on-page status pill | Make a page action with the calling client’s `client` and `visual_reason` fields. |

`tools/list` supplies the individual tool names and schemas. Client settings or a host’s own theme may supply the glyph beside a particular tool. For logo changes, use the [FSB wordmark and app icon rules](../design-system/foundations/brand.md). [MCP icon schema](https://modelcontextprotocol.io/specification/2025-11-25/schema)
