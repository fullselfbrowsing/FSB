# Compatibility and releases

This source release pairs MCP `0.95.0` with extension `0.9.99`. The [npm dist-tag](https://registry.npmjs.org/fsb-mcp-server/latest) and [Chrome Web Store listing](https://chromewebstore.google.com/detail/fsb/badgafnfchcihdfnjneklogedcdkmjfk) identify what a new installation receives. The extension and MCP server have independent release schedules.

Compatibility for this release: MCP 0.95.0 requires extension 0.9.99 or newer for browser selection and the built-in vault.

On December 2, 2026, npm served MCP 0.11.5 and the Chrome Web Store served extension 0.9.95. The trailer walkthrough works with that pair and the source pair above. Browser/profile selection, the `settings` tool, on-page vault prompts, and automatic native-helper installation are part of the newer pair above. The Full Self Browsing plugin for Claude Code reaches its marketplace repository, `fullselfbrowsing/fsb-claude-plugin`, only after the npm release it pins is published. For a source build, load the unpacked extension and configure the MCP client to launch `node` with the absolute path to `mcp/build/index.js`.

## Development and packaging

From the repository root, install the MCP dependencies and build the package:

```sh
npm --prefix mcp ci
npm --prefix mcp run build
npm run test:mcp-smoke
```

The build stages the shared extension action definitions and the installable agent skill. The npm tarball includes compiled JavaScript, the public guides in `docs/`, and native host components. From the package directory, inspect it with `npm pack --dry-run --ignore-scripts`.

## Release a version

Author the release entry in the corresponding changelog. Run `npm run version:set:mcp -- X.Y.Z` for the server or `npm run version:set:extension -- X.Y.Z` for the extension, then `npm run version:check`. Pushing a new MCP version on `main` publishes its verified package to npm. An explicit tag for an unpublished version on `main` also starts the release workflow. For this source release the tag is shown below.

```sh
git tag mcp-v0.95.0 && git push origin mcp-v0.95.0
```

[Server release history](https://github.com/fullselfbrowsing/FSB/blob/main/mcp/CHANGELOG.md) · [Extension release history](https://github.com/fullselfbrowsing/FSB/blob/main/CHANGELOG.md)
