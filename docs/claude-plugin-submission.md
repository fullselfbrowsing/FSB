# Claude plugin: release and directory submission runbook

The Full Self Browsing plugin for Claude Code and Cowork lives in [`plugins/claude/`](../plugins/claude/README.md). This page is the maintainer runbook: how the plugin gets from this repository to Claude users, what must be true before it is submitted to the Claude plugin directory, and the prepared answers for the submission form. Reviewers never read this file; the directory reads only the plugin repository.

## How the plugin ships

- **Source of truth:** `plugins/claude/` in this repository (manifest, launcher, README, and the listing icon at `.claude-plugin/icon.png`, a byte copy of `mcp/assets/fsb-mcp-icon.png` that `scripts/build-icon-corners.mjs` keeps in step) and the agent skill in [`skills/fsb/`](../skills/fsb/SKILL.md) (`SKILL.md` and `references/`). The plugin keeps no copy of the skill: `assembleClaudePlugin` in `scripts/claude-plugin-checks.mjs` adds it under `skills/fsb/` when the plugin is exported. `tests/claude-plugin-spec.test.js` runs the directory's offline checks on that assembled plugin, shared with the export script.
- **Version:** the plugin's `version`, its launcher pin in `.mcp.json` (`npx -y fsb-mcp-server@<version>`) and the commands in its README all equal the MCP package version. `npm run version:set:mcp -- X.Y.Z` moves them with the rest of the MCP release; `npm run version:check` fails if they drift. The Claude directory refuses `@latest`, so the pin is always exact.
- **Public repository:** [`fullselfbrowsing/fsb-claude-plugin`](https://github.com/fullselfbrowsing/fsb-claude-plugin) holds the assembled plugin at its root, plus a single-plugin `marketplace.json`, so Claude Code users can run `claude plugin marketplace add fullselfbrowsing/fsb-claude-plugin`. This monorepo cannot be the submission source: its root `.gitattributes` uses an LFS filter, which stops directory validation, and it is close to the directory's 10,000-file and 50 MiB limits.
- **Mirror:** `.github/workflows/claude-plugin-mirror.yml` exports the folder with `scripts/export-claude-plugin.mjs` and pushes one commit to the plugin repository each time the plugin version changes, after the pinned server release is on npm. Plugin and skill text changes between MCP releases wait for the next release, because Claude only offers updates when the version changes. Do not commit to the plugin repository directly; the next sync overwrites it.
- **Manual sync:** clone the plugin repository outside this checkout, run `node scripts/export-claude-plugin.mjs <clone>`, then commit and push in the clone. The workflow's **Run workflow** button with **force** does the same from CI.

## One-time setup

1. Deploy key for the mirror (run where `gh` is signed in as an owner):

   ```bash
   ssh-keygen -t ed25519 -N '' -C fsb-claude-plugin-mirror -f /tmp/fsb-plugin-mirror
   gh repo deploy-key add /tmp/fsb-plugin-mirror.pub --repo fullselfbrowsing/fsb-claude-plugin --allow-write --title "FSB monorepo mirror"
   gh secret set CLAUDE_PLUGIN_DEPLOY_KEY --repo fullselfbrowsing/FSB < /tmp/fsb-plugin-mirror
   rm /tmp/fsb-plugin-mirror /tmp/fsb-plugin-mirror.pub
   ```

   Make sure no branch rule on the plugin repository blocks a deploy-key push to `main`. The `fullselfbrowsing` organization must also allow deploy keys (organization **Settings > Member privileges > Deploy keys**); GitHub refuses the key with "Deploy keys are disabled for this repository" otherwise. Done on 2026-12-09: the organization allows deploy keys, the key is registered as "FSB monorepo mirror", and a manual run of the workflow cloned the plugin repository with it.

2. Turn on private vulnerability reporting, which the plugin's `SECURITY.md` points to:

   ```bash
   gh api -X PUT repos/fullselfbrowsing/FSB/private-vulnerability-reporting
   ```

## Gates before submitting

Submit only when every item is done. Each one maps to a directory policy or checklist rule that would otherwise hold or reject the listing.

- [x] **Tool annotations are published.** Policy 5.E requires `title`, `readOnlyHint` and `destructiveHint` on every tool. In 1.2.0, the release the plugin pins, all 72 tools declare a `title` and the read-only, destructive, idempotent and open-world hints, from one hand-written map in `mcp/src/tools/annotations.ts`. `tests/mcp-tool-annotations.test.js` lists the tools over the wire and fails when a registered tool has no entry.
- [x] **Dependencies are current.** Policy 5.G requires reasonably current dependencies for local servers. 1.2.0 bundles SDK 1.32.2, ws 8.23.0, smol-toml 1.9.1 and cross-spawn 7.1.2, and still runs on Node 18.20. `npm audit --omit=dev` in `mcp/` reports three advisories, none reachable from FSB: GHSA-mrhx-c7xc-m3w5 (high) in zod 3.25.76, fixed only in zod 4, where both servers accept loopback connections only, so the input comes from a local MCP client; GHSA-rmxm-3fg6-px4f (moderate) in `@hono/node-server` 1.19.19, which affects `serveStatic`, a function FSB never calls; the fix is in 2.x, which needs Node 20; and GHSA-fchq-xxfc-3c5m (low) in hono 4.13.18, which affects its AWS Lambda adapters, code FSB never loads. Rerun the audit before submitting and add any new advisory here with its reason.
- [x] **The Web Store extension matches the privacy policy.** Extension 0.9.95 always registers with `full-selfbrowsing.com` and keeps a relay socket that carries usage totals, while the privacy page says server sync is off by default. 0.9.99 removes the relay, and the plugin README already requires 0.9.99 or later and no longer lists the relay. The Chrome Web Store serves 0.9.99 (checked 2026-12-09).
- [x] **No undisclosed CAPTCHA service.** FSB autopilot used to send CAPTCHA requests to `2captcha.com` when the user saved a 2Captcha key, and the privacy page did not mention it. Extension 0.9.99 removes the solver: autopilot hands CAPTCHAs to the user, and an install or update deletes a saved key. The privacy page needs no change.
- [x] Recommended: reword the `drag` and `drag_variable_speed` tool descriptions that describe slider CAPTCHAs and evading bot detection, stop serving the slider-CAPTCHA site guide over MCP, and fix the task-outcome tool descriptions that still mention the retired `start_visual_session`. Reviewers read every tool description. Done in 0.95.0 and extension 0.9.99: the drag tools describe the straight drag they perform, the task-outcome tools no longer name `start_visual_session`, and the slider CAPTCHA guide, which nothing loaded, is deleted.
- [x] `claude plugin validate <plugin-repo-clone> --profile directory` passes on the exported copy. It passed with nothing to report on the 0.95.0 export, before and after the rounded listing icon (decision 0033), with Claude Code 2.1.335 on 2026-12-09.

## Submitting

Submit from the organization that should own the listing long term: the first organization to submit a repository folder holds that listing, and the repository and folder cannot be changed afterwards. Drafts count toward the limit of 10 submissions per 24 hours.

1. Open <https://claude.ai/directory/manage>, choose **Submit new**, then **Plugin bundle**.
2. **Source:** repository `fullselfbrowsing/fsb-claude-plugin`; leave **Plugin path** empty (the plugin is at the root); leave **Branch or tag** empty to follow `main`. Select **Validate** and fix any blocking finding in `plugins/claude/`, then let the mirror push and re-validate.
3. **Listing details** come from `plugin.json` and the README. Change them in `plugins/claude/`, not in the portal.
4. **Data handling** (answer for the pinned release; recheck against the privacy page before submitting):
   - *Reads or stores personal data?* Yes. On request it reads page text, page structure, screenshots and spreadsheet ranges from the user's own signed-in browser and returns them to Claude. Saved-login and saved-card list tools return the site and username, or the card brand, last four digits and cardholder name; passwords, full card numbers and security codes are filled inside the extension and never returned. Locally it stores screenshots under `~/.fsb/screenshots` (deleted after 7 days), a loopback pairing secret, rotating diagnostic logs, redacted session-replay records in the extension (30 days by default, adjustable or off), and FSB memory until the user clears it.
   - *Sends data to services other than declared connectors?* Yes, as disclosed in the README: `npx` downloads the pinned package from the npm registry; the companion extension sends opt-out anonymous telemetry (install ID, MCP client label, model name, token counts, active-agent count; a coarse region derived from the IP, which is then discarded) to `full-selfbrowsing.com`; FSB autopilot, on builds that have it, sends the task and page summaries to the AI provider the user configures; and the browser contacts the sites the user directs it to.
   - *Retention:* Raw telemetry events expire after 7 days. Per-install daily rollups are kept indefinitely unless erased through the privacy page's forget endpoint. Global aggregates are kept indefinitely. Local retention is described above.
   - *Intended for people under 18?* No.
5. **Compliance:** confirm a contact email someone monitors, and check all four acknowledgements.
6. **Review and submit:** keep the **GitHub push webhook**; leave first-version publishing to the Anthropic reviewer. Every version is held for a person anyway, because the launcher runs a pinned npm package.

## Findings to expect

- **Field rules for an unverified organization:** until `fullselfbrowsing` is a Verified organization, the validator accepts only these top-level `plugin.json` keys: the fields Claude Code reads, the listing fields `icon`, `documentationUrl`, `supportUrl` and `privacyPolicyUrl`, and `categories`, `tags`, `contributors`, `_comment` and `$comment`. It reported `network` as unknown, so the plugin no longer sets it; the README still discloses `registry.npmjs.org`. `.mcp.json` may carry only `mcpServers`, plus `$schema`, `description`, `_comment` and `//` as text. The listing icon must be at `.claude-plugin/icon.png` (finding ICON_PLACED_ELSEWHERE). `scripts/claude-plugin-checks.mjs` enforces all three.
- **Runs a pinned npx package** (held, always): expected for a local server distributed through npm. The README's "What this plugin runs, sends and fetches" section and the package source under `mcp/` answer it.
- **Name matches a known brand** (possible hold): "Full Self Browsing" can read as close to "Full Self-Driving". It is the product's own name, used by the Chrome Web Store listing, the website and the npm package.
- **Windows executables in the npm package:** the tarball includes small Windows helper executables built from the bundled C sources. They are used only by an explicit `install --native-host` command on Windows, never by the stdio server the plugin starts.
- **`invoke_capability`** runs site capabilities, including writes, through one tool; it is annotated as destructive so hosts can ask first.
- **`execute_js`** runs JavaScript in the user's page. Its description leads with reading and sends actions to the manual tools, as the plugin skill does. On pages whose Content Security Policy forbids eval, Chrome runs it through FSB's existing debugger session on a tab the agent owns; Safari refuses it.

If a version stays held without a clear finding, use **Get help / Contact Anthropic** on the plugin's page in the portal, or email `directory@anthropic.com`.

## After the listing goes live

- Limit the listed surfaces to Claude Code and Cowork, since chat ignores local MCP servers.
- Keep the README's disclosure table current with each extension and MCP release; it must describe the pinned release.
