# Use FSB in your agent

FSB lets an MCP agent work in your browser profile. The skill teaches it how to find the
right tab, interact with a site and verify what happened. The extension and MCP server
provide the connection.

## Install the skill

For Claude Code on the browser's machine, run:

```sh
npx -y fsb-mcp-server@latest install --claude-code
```

Reload Claude Code and check `/mcp` for the browser tools. The release that bundles the skill also installs it through this command. Or install the Full Self Browsing plugin, which carries this skill and a pinned server: `claude plugin install full-self-browsing --marketplace fullselfbrowsing/fsb-claude-plugin`. Keep one of the two. [Release compatibility](https://github.com/fullselfbrowsing/FSB/blob/main/mcp/docs/releases.md)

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

[First-task walkthrough](https://github.com/fullselfbrowsing/FSB/blob/main/mcp/README.md#try-your-first-task).

- "Open FSB's About page in a new tab. Find the demo trailer and give me its title and YouTube link."
- "In my work browser profile, open the invoice list and tell me the latest invoice date."
- "Watch the availability field on this page and tell me when it changes."
