# Use FSB in your agent

FSB lets an MCP agent work in your browser profile. The skill teaches it how to find the
right tab, interact with a site and verify what happened. The extension and MCP server
provide the connection.

## Install the skill

For Claude Code, install the plugin and reload Claude Code:

```sh
claude plugin install fsb --marketplace fullselfbrowsing/FSB
```

The plugin includes the skill and starts the browser tools. On the browser's machine,
`npx -y fsb-mcp-server@latest install --claude-code` installs the same bundle and
sets up the native helper. Either command is sufficient. Use `/mcp` to check the
connection. The marketplace command requires the release named in the plugin's
`.mcp.json` to be available on npm.

For other skill installations:

- With the [skills CLI](https://github.com/vercel-labs/skills), run
  `npx skills add https://github.com/fullselfbrowsing/FSB/tree/main/skills/fsb`.
  Select your agent when prompted. The folder URL selects the generic skill.
- For claude.ai, upload the FSB-Skill zip from [GitHub Releases](https://github.com/fullselfbrowsing/FSB/releases)
  in the Skills settings. Keep the zip intact.
- For OpenClaw, the skill is also available on [ClawHub](https://clawhub.ai/lakshmanturlapati/full-selfbrowsing).

## Connect the browser

Install FSB in the browser profile you want the agent to use. Keep a normal window open.
[Chrome Web Store](https://chromewebstore.google.com/detail/badgafnfchcihdfnjneklogedcdkmjfk)

On the browser's machine you need Node 18.20 or newer and npx to run the MCP server.
Configure your agent's MCP connection, restart or reload the agent, then check that it
offers FSB tools. Cloud clients need a connector that can reach the server.
[Connection instructions and doctor output](references/setup.md)

## Try it

- "Use FSB to read the main heading on example.org in a new tab."
- "In my work browser profile, open the invoice list and tell me the latest invoice date."
- "Watch the availability field on this page and tell me when it changes."
