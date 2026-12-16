# Connect an MCP client

Run `npx -y fsb-mcp-server@latest install --list` to see the platforms available in your installed release. Some are file-based, some delegate to a native CLI, and some print manual instructions when the host does not expose a safe config file.

Common file or CLI targets:

| Flag | Client |
|------|--------|
| `--claude-desktop` | Claude Desktop |
| `--claude-code` | Claude Code |
| `--cursor` | Grok Build (formerly Cursor) |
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
| `--t3-code` | T3 Code |

Cursor is now called Grok Build. Its desktop app still reads `~/.cursor/mcp.json`, so the flag is still `--cursor`.

Instruction-only or UI-driven targets include JetBrains, ChatGPT, Claude.ai, and Warp. Run `install --list` to see the current registry, config paths, and detection status on your machine.

### Install with no flag

`npx -y fsb-mcp-server@latest install` names no platform, so it goes to every agent the installer detects on the machine. A file-based agent counts as detected when its config file, or the folder that holds it, exists. Gemini CLI counts only when `~/.gemini/settings.json` exists, because Antigravity keeps its configs in `~/.gemini` too. Claude Code counts when its `claude` command answers. The run lists what it found, writes each config, and ends with one summary and the agents it did not find. To set up an agent it did not detect, name its flag. When it detects none, it sets up the native helper and prints the usage.

`--all` differs in two ways: it also tries Claude Code when the `claude` command is missing, and it prints a line for each platform it skips.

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

For the other agents, `install` places the plain skill folder, `fsb/`, in the user-level skills folder the agent's own documentation names:

| Platform flags | Skills folder |
|---|---|
| `--cursor`, `--codex`, `--zed`, `--gemini`, `--goose`, `--opencode`, `--roo-code`, `--kilo-code`, `--amp`, `--t3-code` | `~/.agents/skills` |
| `--cline` | `~/.cline/skills` |
| `--vscode` | `~/.copilot/skills` |
| `--antigravity` | `~/.gemini/config/skills` (`~/.gemini/antigravity/skills` for older releases) |

One copy in `~/.agents/skills` serves every agent that reads that folder, so none of them lists the skill twice. T3 Code has no skills folder of its own: each agent it runs loads skills from its own folders, and Codex, Grok Build and OpenCode read `~/.agents/skills`. Claude Desktop, Continue, Amazon Q, BoltAI and the instruction-only targets get the server alone: they have no documented user-level skills folder, or take skills by upload. `--no-skill` configures the server without writing the skill.

The installer records the files it wrote in `fsb/.fsb-install.json`. A reinstall replaces only those files, and leaves alone a file you edited and a folder another tool linked in. `uninstall --<platform>` removes the skill once no other agent that reads the same folder still has FSB, and keeps edited files.

The [FSB Agent Skill](https://github.com/fullselfbrowsing/FSB/blob/main/skills/fsb/SKILL.md) covers setup, tab ownership, browser actions and verification for MCP agents. For OpenClaw, configure the stdio server in the host's native format using the [setup reference](https://github.com/fullselfbrowsing/FSB/blob/main/skills/fsb/references/setup.md).

Run `npm run package:skill` from the repository root to build `dist/skill/FSB-Skill-<version>.zip`. The archive contains the installable `fsb/` folder.

### Installer Behavior

The installer writes the smallest config entry needed for the selected platform:

```text
command: npx
args: -y fsb-mcp-server@latest
```

For file-based targets, existing config files are parsed, updated, and serialized back in the platform's expected format: JSON, JSONC, TOML, or YAML. Cline entries also set `timeout: 1800`, and reinstalling keeps the `timeout`, `disabled`, and `autoApprove` settings Cline stores on the entry. T3 Code entries are written in the shape T3 Code saves them in, `{ "enabled": true, "transport": { "type": "stdio", ... } }`, so an install after T3 Code has rewritten the file finds nothing to change, and reinstalling keeps `"enabled": false` on a server switched off. For Claude Code, the installer places the skill and server definition in the active profile. With `--no-skill` it uses `claude mcp add --scope user` for the standalone server. For the other agents with a skills folder it writes the config entry and then the skill. For instruction-only targets, it prints steps instead of guessing at a private config path.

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

Claude Desktop, Grok Build (formerly Cursor, `~/.cursor/mcp.json`), T3 Code, and most JSON-based clients:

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

Grok Build in the terminal (`grok`) also loads `~/.cursor/mcp.json` and `~/.claude.json` by default, so installing for the desktop app or Claude Code reaches it too. To add FSB to the terminal app alone:

```bash
grok mcp add fsb -- npx -y fsb-mcp-server@latest
```

T3 Code gives the servers in its own list to every agent it runs. The list is the `mcpServers` object in `~/.t3/userdata/settings.json`, or in `userdata/settings.json` under `T3CODE_HOME` when that is set. The file also holds T3 Code's other settings, so add the `fsb` entry above to that object rather than replacing the file. **Settings > Tools** in T3 Code adds the same server, and its **Found in your agents** list can copy an `fsb` entry another agent already has.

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

After editing config files, restart or reload the host client if tools do not appear. Claude Code is usually active immediately after `claude mcp add`; Grok Build (formerly Cursor), Claude Desktop, VS Code, and Antigravity often need a restart, refresh, or trust/start action in their MCP UI. T3 Code reads its settings file as soon as it is saved, and agent sessions get FSB when they next start.
## OpenCode, OpenClaw, and other hosts

For OpenCode, use `install --opencode` or add a local server entry:

```json
{ "mcp": { "fsb": { "type": "local", "command": ["npx", "-y", "fsb-mcp-server@latest"] } } }
```

For OpenClaw and Hermes, configure the same command and arguments in the host’s MCP integration. For Antigravity, open **Manage MCP Servers** and refresh the list. Run `npx -y fsb-mcp-server@latest setup` for host-specific paths, restart instructions, and examples for the instructions-only clients.

[Package quick start](../README.md) · [Connection diagnostics](runtime.md#diagnostics)
