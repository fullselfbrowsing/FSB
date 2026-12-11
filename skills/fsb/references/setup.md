# Connect FSB

Install the extension in the intended Chrome, Edge or Brave profile and open a normal
window. For an unpacked release, extract the extension zip, enable Developer mode on
the browser's extensions page and choose Load unpacked for the folder containing the
manifest. Record the extension ID shown there. A different path or profile may have a
different ID. If installing the native helper for that build, use its actual ID with
`npx -y fsb-mcp-server@latest install --native-host --extension-id <id>`.
[Extension downloads](https://github.com/fullselfbrowsing/FSB/releases)

## Claude Code

Run `npx -y fsb-mcp-server@latest install --claude-code` and restart the client.
Open `/mcp` to find FSB. The Full Self Browsing plugin is the other route:
`claude plugin install full-self-browsing --marketplace fullselfbrowsing/fsb-claude-plugin`
installs this skill with a pinned server. Keep one of the two. The npm installer can
place the skill and native helper alongside the server.
[Release compatibility](https://github.com/fullselfbrowsing/FSB/blob/main/mcp/docs/releases.md)

## Choose the host

Run these on the machine running the browser, with Node 18.20 or newer and npx:

```sh
npx -y fsb-mcp-server@latest install --list
npx -y fsb-mcp-server@latest install --claude-code
```

Replace the example flag with the one printed for the intended host. With no flag,
`npx -y fsb-mcp-server@latest install` sets up every agent it detects on the machine. File-based flags
include --claude-desktop, --cursor, --vscode, --antigravity, --cline, --zed, --codex,
--gemini, --continue, --roo-code, --kilo-code, --goose, --amazon-q, --amp, --boltai,
--opencode and --t3-code. Claude Code uses its CLI. Restart or reload the client after installation.

JetBrains, ChatGPT, claude.ai and Warp have instructions-only flags. Run
`npx -y fsb-mcp-server@latest setup` for the host's snippet and connection steps.
For manual stdio hosts, including OpenClaw and Hermes, use the server entry below in
the host's native format. The outer key varies by host. This example is for JSON clients
that use mcpServers.

```json
{
  "mcpServers": {
    "fsb": {
      "command": "npx",
      "args": ["-y", "fsb-mcp-server@latest"]
    }
  }
}
```

For a client that uses Streamable HTTP, run `npx -y fsb-mcp-server@latest serve` and
connect it to `http://127.0.0.1:7226/mcp` on that machine. A cloud host cannot reach
another machine's loopback address. Follow its connector setup instructions.

## Diagnose a connection

```sh
npx -y fsb-mcp-server@latest doctor
npx -y fsb-mcp-server@latest status --watch
npx -y fsb-mcp-server@latest wait-for-extension
```

Read the first failing layer and its Next action. Status follows the connection as it
changes. Use wait-for-extension to wait for attachment before starting a task.

| Layer ID | Printed label | Action |
|---|---|---|
| `package` | Package / version parity | Reinstall or rebuild the MCP package whose runtime and metadata disagree. |
| `config` | Configuration | For a missing model on a build with built-in Autopilot, set a provider and model if you use that feature. On MCP-only Chrome, use the direct browser tools. Older installations may still report the missing model. |
| `bridge` | Bridge ownership | Keep the local bridge owner running. Check status to see whether this client is its relay. |
| `auth` | Bridge authorization | Check that the reported extension ID is the intended one. For a stale pairing, run `npx -y fsb-mcp-server@latest pair --reset`, then fully quit and restart the browser and reconnect. |
| `extension` | Extension attachment | Open the intended profile, enable FSB and wait for attachment. |
| `no_browser_window` | Browser window | Open a normal browser window in the attached profile. |
| `content_script` | Content script availability | Open a normal HTTPS page, refresh it and wait for readiness. |
| `tool_routing` | Tool routing | Read the failing probe, check the named route, reload the extension and reconnect the client as directed. |
| `healthy` | Healthy | Open a task tab and try a page read. |
