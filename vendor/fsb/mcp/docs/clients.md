# Connect an MCP client

Run `npx -y fsb-mcp-server@latest install --list` to see the platforms available in your installed release. Some are file-based, some delegate to a native CLI, and some print manual instructions when the host does not expose a safe config file.

Common file or CLI targets:

| Flag | Client |
|------|--------|
| `--claude-desktop` | Claude Desktop |
| `--claude-code` | Claude Code |
| `--cursor` | Cursor |
| `--vscode` | VS Code |
| `--antigravity` | Antigravity |
| `--cline` | Cline (VS Code, JetBrains, CLI) |
| `--zed` | Zed |
| `--codex` | Codex CLI / Codex IDE |
| `--gemini` | Gemini CLI |
| `--continue` | Continue |
| `--roo-code` | Roo Code |
| `--kilo-code` | Kilo Code |
| `--goose` | Goose |
| `--amazon-q` | Amazon Q |
| `--amp` | Amp |
| `--boltai` | BoltAI |
| `--opencode` | OpenCode |

Instruction-only or UI-driven targets include JetBrains, ChatGPT, Claude.ai, and Warp. Run `install --list` to see the current registry, config paths, and detection status on your machine.

### Agent Skill

Claude Code can install the skill and browser tools together as the Full Self Browsing plugin, from its own marketplace repository:

```sh
claude plugin install full-self-browsing --marketplace fullselfbrowsing/fsb-claude-plugin
```

The plugin launches the exact `fsb-mcp-server` release it pins. Its source is [`plugins/claude/`](../../plugins/claude/README.md) with the skill from [`skills/fsb/`](../../skills/fsb/USAGE.md).
In the release that bundles the skill, the npm installer, `npx -y fsb-mcp-server@latest install --claude-code`, places the bundle
in the user's Claude skills directory and also sets up the native helper. It honors
`CLAUDE_CONFIG_DIR`. Reload plugins or restart Claude Code, then check `/mcp`.
An existing standalone registration keeps its tool names and receives the skill.
Use `--dry-run` to preview paths or `--no-skill` to choose the standalone server.
Uninstall with the same installer that supplied the bundle. The npm uninstaller keeps
edited files and reports any marketplace installation managed by Claude.

The [FSB Agent Skill](https://github.com/fullselfbrowsing/FSB/blob/main/skills/fsb/SKILL.md) covers setup, tab ownership, browser actions and verification for MCP agents. For OpenClaw, configure the stdio server in the host's native format using the [setup reference](https://github.com/fullselfbrowsing/FSB/blob/main/skills/fsb/references/setup.md).

Run `npm run package:skill` from the repository root to build `dist/skill/FSB-Skill-<version>.zip`. The archive contains the installable `fsb/` folder.

### Installer Behavior

The installer writes the smallest config entry needed for the selected platform:

```text
command: npx
args: -y fsb-mcp-server@latest
```

For file-based targets, existing config files are parsed, updated, and serialized back in the platform's expected format: JSON, JSONC, TOML, or YAML. Cline entries also set `timeout: 1800`, and reinstalling keeps the `timeout`, `disabled`, and `autoApprove` settings Cline stores on the entry. For Claude Code, the installer places the skill and server definition in the active profile. With `--no-skill` it uses `claude mcp add --scope user` for the standalone server. For instruction-only targets, it prints steps instead of guessing at a private config path.

Use `--dry-run` before `--all` when you want to see planned writes without changing files.

### Manual Setup

Claude Code:

```bash
claude mcp add --scope user fsb -- npx -y fsb-mcp-server@latest
```

Codex CLI / Codex IDE (`~/.codex/config.toml`):

```toml
[mcp_servers.fsb]
command = "npx"
args = ["-y", "fsb-mcp-server@latest"]
```

Claude Desktop, Cursor (`~/.cursor/mcp.json`), and most JSON-based clients:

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

VS Code uses the `servers` root key and requires `type: "stdio"`:

```json
{
  "servers": {
    "fsb": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "fsb-mcp-server@latest"]
    }
  }
}
```

Cline (`~/.cline/data/settings/cline_mcp_settings.json`) is shared by the Cline VS Code extension, JetBrains plugin, and CLI. The installer honors `CLINE_MCP_SETTINGS_PATH`, `CLINE_DATA_DIR`, and `CLINE_DIR` the way Cline does, and falls back to the VS Code extension-storage file used by older Cline builds only when no override is set and no shared settings directory exists. `timeout` is in seconds: Cline applies one fixed timeout per request, 60 seconds by default, which would cut off a long `run_task`.

```json
{
  "mcpServers": {
    "fsb": {
      "command": "npx",
      "args": ["-y", "fsb-mcp-server@latest"],
      "timeout": 1800
    }
  }
}
```

After editing config files, restart or reload the host client if tools do not appear. Claude Code is usually active immediately after `claude mcp add`; Cursor, Claude Desktop, VS Code, and Antigravity often need a restart, refresh, or trust/start action in their MCP UI.
## OpenCode, OpenClaw, and other hosts

For OpenCode, use `install --opencode` or add a local server entry:

```json
{ "mcp": { "fsb": { "type": "local", "command": ["npx", "-y", "fsb-mcp-server@latest"] } } }
```

For OpenClaw and Hermes, configure the same command and arguments in the host’s MCP integration. For Antigravity, open **Manage MCP Servers** and refresh the list. Run `npx -y fsb-mcp-server@latest setup` for host-specific paths, restart instructions, and examples for the instructions-only clients.

[Package quick start](../README.md) · [Connection diagnostics](runtime.md#diagnostics)
